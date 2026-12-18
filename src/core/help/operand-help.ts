import { formatDocPage } from '@optique/core/doc';
import type { DocPageFormatOptions } from '@optique/core/doc';
import {
	renderErrorMessage,
	withAutomaticWidth,
} from '@optique/core/internal/terminal';
import { message, optionName } from '@optique/core/message';
import type { Message } from '@optique/core/message';
import { getDocPage } from '@optique/core/parser';
import type { Mode, Parser } from '@optique/core/parser';
import type { Usage, UsageTerm } from '@optique/core/usage';
import type { RunOptions } from '@optique/run';

import type { Landing } from '../tree/landing.ts';
import type { Context } from '../command.ts';

const variable = (name: string): string | undefined =>
	process.env[name];

/** Mirrors `runAsync`'s colour detection, for options that set none. */
function colourDetected(): boolean | undefined {
	if ((variable('FORCE_COLOR') ?? '') !== '') return true;
	if ((variable('NO_COLOR') ?? '') !== '') return false;
	if (variable('NODE_DISABLE_COLORS') !== undefined) return false;
	return process.stdout.isTTY;
}

/** Mirrors `runAsync`'s width detection, for options that set none. */
function widthDetected(): number | undefined {
	const { columns } = process.stdout;
	if (Number.isInteger(columns) && columns > 0) return columns;
	const value = variable('COLUMNS');
	if (value === undefined || value === '' || /[^0-9]/u.test(value))
		return undefined;
	const width = Number(value);
	return Number.isInteger(width) && width > 0 ? width : undefined;
}

function formatting(options: RunOptions) {
	const format = <F extends object>(own: F): F =>
		options.maxWidth === undefined ? withAutomaticWidth(own) : own;

	return {
		colors: options.colors ?? colourDetected(),
		maxWidth: options.maxWidth ?? widthDetected(),
		format,
	};
}

/**
 * `usage` with each ancestor group's operand after the group's name,
 * where Optique's page drops it.
 */
function withOperands<C extends Context>(
	usage: Usage,
	{ path, operands }: Landing<C>,
): Usage {
	const above = operands.filter(
		({ group }) => group.length < path.length,
	);
	if (above.length === 0) return usage;
	const prefix: UsageTerm[] = [];
	let at = 0;
	for (const term of usage.slice(0, path.length)) {
		if (term.type !== 'command') break;
		at++;
		prefix.push(term);
		const operand = above.find(({ group }) => group.length === at);
		if (operand)
			prefix.push({
				type: 'optional',
				terms: [{ type: 'argument', metavar: operand.metavar }],
			});
	}
	// One sequence: help would otherwise sort every command term, then
	// every positional, out of this order.
	return [{ type: 'sequence', terms: prefix }, ...usage.slice(at)];
}

/**
 * The help page at `landed`'s path as `runAsync` prints it, each
 * ancestor's operand after its name. No operand word is parsed.
 */
export async function pageAcross<C extends Context>(
	options: RunOptions,
	program: Parser<Mode, unknown, unknown>,
	landed: Landing<C>,
): Promise<string> {
	const doc = await getDocPage(program, [...landed.path]);
	if (!doc) throw new Error(`no help page at ${landed.path.join(' ')}`);
	const { colors, maxWidth, format } = formatting(options);
	const shown: DocPageFormatOptions = {
		messageFormatter: options.messageFormatter,
		theme: options.theme,
		colors,
		maxWidth,
		termWidth: options.termWidth,
		showDefault: options.showDefault,
		showChoices: options.showChoices,
		sectionOrder: options.sectionOrder,
		showUsage: options.showUsage,
	};
	return formatDocPage(
		options.programName ?? '',
		{
			...doc,
			usage: doc.usage && withOperands(doc.usage, landed),
			examples: undefined,
			author: undefined,
			bugs: undefined,
			footer: doc.footer ?? options.footer,
		},
		format(shown),
	);
}

/** `error` as `runAsync` writes one. */
function rendered(options: RunOptions, error: Message): string {
	const { colors, maxWidth, format } = formatting(options);
	return renderErrorMessage(
		error,
		format({
			messageFormatter: options.messageFormatter,
			theme: options.theme,
			colors,
			quotes: colors !== true,
			maxWidth,
		}),
	);
}

/** Help's error for a word it cannot place. */
export const unplaced = (options: RunOptions, word: string): string =>
	rendered(
		options,
		message`Unexpected option or subcommand: ${optionName(word)}.`,
	);

/** A run's parse error for a word it cannot place. */
export const unexpected = (options: RunOptions, word: string): string =>
	rendered(options, message`Unexpected option or argument: ${word}.`);
