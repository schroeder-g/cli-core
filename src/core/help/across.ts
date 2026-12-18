import { or } from '@optique/core/constructs';
import type { RunOptions } from '@optique/run';
import { noop } from 'es-toolkit/function';

import { helpPage, parseError, parsedBy } from './page.ts';
import type { LineWriters } from './report.ts';
import { unplaced } from './operand-help.ts';
import type { Misused } from './usage.ts';
import { helpWords } from '../routing/purpose.ts';
import { withGlobals } from '../tree/globals.ts';
import { HELP } from '../argv.ts';
import type { DeclaredGlobals, Reading } from '../argv.ts';
import { landing, membersOf } from '../tree/landing.ts';
import type { Landing } from '../tree/landing.ts';
import { nameOf } from '../command.ts';
import type { CommandParser, Context } from '../command.ts';
import { Exit, REFUSED } from '../exit.ts';
import { landedAt } from '../landed.ts';
import { unquotedOf } from '../routing/routed.ts';
import type { Loaded } from '../tree/whole.ts';

/**
 * Help asked past an operand group: where its words land, the words,
 * and the argv less the help command and the words it landed on.
 */
interface HelpAcross<C extends Context> {
	readonly at: Landing<C>;
	readonly words: readonly string[];
	readonly past: readonly string[];
	/** Whether the help command asked it, not a help flag. */
	readonly asked: boolean;
}

/**
 * The help `argv` asks past an operand group, a help flag after a `--`
 * that quotes an operand asking it too; none for any other argv.
 */
export function helpPastOperands<C extends Context>(
	commands: readonly CommandParser<C>[],
	{ read, valued }: Reading,
	argv: readonly string[],
): HelpAcross<C> | undefined {
	const words = read.landed(argv);
	if (!read.wantsHelp(unquotedOf(commands, read, argv)))
		return undefined;
	const named = helpWords(read, argv);
	const asked = named ?? words;
	const at = landing(commands, asked);
	if (at.operands.length === 0) return undefined;
	const lead = named === undefined ? 0 : 1;
	const landedOn = new Set(
		landedAt(argv, valued).slice(0, lead + at.read),
	);
	return {
		at,
		words: asked,
		past: argv.filter((_, index) => !landedOn.has(index)),
		asked: named !== undefined,
	};
}

/**
 * Whether Optique's help refuses the words past `leaf`, read as they
 * would be with no operand group above it; its error goes to `misused`.
 */
async function refusedPast<C extends Context>(
	options: RunOptions,
	globals: DeclaredGlobals | undefined,
	leaf: CommandParser<C>,
	{ past, asked }: HelpAcross<C>,
	misused: (message: string, shown: string) => Promise<void>,
): Promise<boolean> {
	const words = [nameOf(leaf), ...past];
	try {
		await parsedBy(
			withGlobals(or(leaf), globals),
			{
				...options,
				args: asked ? [HELP, ...words] : words,
				stdout: noop,
			},
			misused,
		);
	} catch (error) {
		if (!(error instanceof Exit)) throw error;
		return error.code !== 0;
	}
	return false;
}

/**
 * Help past an operand group, which reads no operand's value: its page
 * is cli-core's, and a word it cannot place is refused as Optique's is.
 */
export async function helpAcross<C extends Context>(
	options: RunOptions,
	tree: Loaded<C>,
	helping: HelpAcross<C>,
	write: LineWriters & {
		readonly misused: Misused<C>;
		readonly globals: DeclaredGlobals | undefined;
	},
): Promise<number> {
	const { command, path, read } = helping.at;
	const word = helping.words[read];

	const refuse = (message: string, shown: string) =>
		write.misused(tree, path, { message, detail: [], try: [] }, shown);

	const leaf =
		command !== undefined && membersOf(command) === undefined
			? command
			: undefined;
	if (leaf !== undefined) {
		if (
			await refusedPast(options, write.globals, leaf, helping, refuse)
		)
			return REFUSED;
	} else if (word !== undefined) {
		const error = unplaced(options, word);
		await refuse(parseError([error]), error);
		return REFUSED;
	}
	await helpPage(options, tree, path, write.out);
	return 0;
}
