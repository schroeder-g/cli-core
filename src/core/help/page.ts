import { stripVTControlCharacters } from 'node:util';
import type { DocFragment } from '@optique/core/doc';
import type { Message } from '@optique/core/message';
import { runAsync } from '@optique/run';
import type { RunOptions } from '@optique/run';

import { copyOf } from '../../args/copy.ts';
import { pageAcross } from './operand-help.ts';
import { helpWords } from '../routing/purpose.ts';
import type { Program, Said } from '../spec.ts';
import type { GlobalsReading } from '../tree/globals.ts';
import {
	COMMANDS_SECTION,
	FLAGS_SECTION,
	synopsisOver,
	VARIABLES_SECTION,
} from '../tree/synopsis.ts';
import {
	argvReader,
	ALL_OPTION,
	HELP,
	HELP_FLAGS,
	JSON_OPTION,
	valuedOptions,
} from '../argv.ts';
import { PARAGRAPH_BREAK, paragraphs } from '../tree/builders.ts';
import { landing } from '../tree/landing.ts';
import { doc, prose } from '../command.ts';
import type { Context } from '../command.ts';
import type { Config, VariableDescription } from '../config.ts';
import { VERSION_FLAG } from './describe.ts';
import { overEntries } from '../marks.ts';
import { Exit, EXIT_CODES, REFUSED } from '../exit.ts';
import type { ExitMeaning } from '../exit.ts';
import { withoutHint } from './spelling.ts';
import { isSecretEntry } from '../tree/options.ts';
import type { Loaded } from '../tree/whole.ts';

/** What separates a help page's usage from the paragraphs under it. */
const USAGE_LABEL = 'Usage:';

const ERROR_LABEL = /^Error: /;

export const exitsOf = <C extends Context>(
	spec: Said<C>,
): readonly ExitMeaning[] => spec.exits ?? EXIT_CODES;

/**
 * What a help page is of: the root, a group, or a leaf, which lists no
 * command.
 */
type Page = 'root' | 'group' | 'leaf';

/**
 * The line that points to the help search of the program `name`, as a
 * page that lists commands closes on it and a usage error ends on it:
 * `Find a command: <name> help <word>`, `<word>` written so.
 */
export const findCommandLine = (name: string): string =>
	`Find a command: ${name} help <word>`;

export const searchLine = <C extends Context>({
	name,
	search,
}: Said<C>): string | undefined =>
	search === false ? undefined : findCommandLine(name);

/**
 * What closes a help page of `spec`: its footer, then its exit codes,
 * a page that lists commands pointing to the search between them.
 */
const closingOf = <C extends Context>(spec: Said<C>, page: Page) => {
	const { name } = spec;
	const exits = exitsOf(spec)
		.map(({ code, means }) => `${code} ${means}`)
		.join('; ');
	const find = page === 'leaf' ? undefined : searchLine(spec);
	return paragraphs(
		prose(spec.footer),
		prose(
			find === undefined || page !== 'root'
				? undefined
				: `Every command: ${name} help ${ALL_OPTION}, or as JSON: ${name} help ${JSON_OPTION}`,
		),
		prose(find),
		doc(`Exit codes: ${exits}.`),
	);
};

// Optique writes its own usage above an invalid help command whatever
// aboveError says; the run writes the usage it reached instead.
const isUsage = (line: string) =>
	stripVTControlCharacters(line).startsWith('Usage:');

/** Optique's parse error, as it wrote it, plain and unlabelled. */
export const parseError = (lines: readonly string[]) =>
	stripVTControlCharacters(lines.join('\n'))
		.trim()
		.replace(ERROR_LABEL, '');

/** `fragment`, a secret option's or argument's default and choices cut. */
const unrevealing = (fragment: DocFragment): DocFragment =>
	overEntries(fragment, entry =>
		isSecretEntry(entry)
			? { ...entry, default: undefined, choices: undefined }
			: entry,
	);

const variablesSection = (
	variables: readonly VariableDescription[],
): DocFragment => ({
	type: 'section',
	title: VARIABLES_SECTION,
	entries: variables.map(({ name, description }) => ({
		term: { type: 'literal', value: name },
		description: prose(description),
	})),
});

/** `fragment`, `--version` closing the flags where it lists them. */
const listingVersion = (fragment: DocFragment): DocFragment =>
	fragment.type === 'section' && fragment.title === FLAGS_SECTION
		? {
				...fragment,
				entries: [
					...fragment.entries,
					{
						term: { type: 'option', names: VERSION_FLAG.names },
						description: doc(VERSION_FLAG.description),
					},
				],
			}
		: fragment;

/**
 * `program`, each help page closed by `closing` after the command's own
 * footer, which Optique's footer option would replace.
 */
function closedBy<C extends Context>(
	program: Program<C>,
	closing: (listsCommands: boolean) => Message,
	variables: readonly VariableDescription[],
	versioned = false,
): Program<C> {
	return Object.defineProperty(copyOf(program), 'getDocFragments', {
		value: (...args: Parameters<Program<C>['getDocFragments']>) => {
			const found = program.getDocFragments(...args);
			const fragments = found.fragments
				.map(unrevealing)
				.map(fragment =>
					versioned ? listingVersion(fragment) : fragment,
				);
			const lists = found.fragments.some(
				fragment =>
					fragment.type === 'section'
					&& fragment.title === COMMANDS_SECTION,
			);
			return Object.assign(copyOf(found), {
				fragments:
					variables.length === 0
						? fragments
						: [...fragments, variablesSection(variables)],
				footer: paragraphs(found.footer, closing(lists)),
			});
		},
	});
}

/** What closes a help page: the spec, and the config's variables. */
interface Closing<C extends Context, T> {
	readonly spec: Said<C>;
	readonly config: Config<T>;
}

/** `program` closed for `argv`: the variables on the root's page alone. */
export const closedFor = <C extends Context, T>(
	{ spec, config }: Closing<C, T>,
	program: Program<C>,
	argv: readonly string[],
	read = argvReader(valuedOptions(program.usage), spec.globals),
): Program<C> => {
	const atRoot =
		(helpWords(read, argv) ?? read.landed(argv)).length === 0;
	const listing = atRoot ? 'root' : 'group';
	return closedBy(
		program,
		lists => closingOf(spec, lists ? listing : 'leaf'),
		atRoot ? (config.variables ?? []) : [],
		atRoot && spec.version !== undefined,
	);
};

/**
 * What every parse of `spec`'s argv shares: its prose, help and
 * completion.
 */
export const sharedOptions = <C extends Context>(
	spec: Said<C>,
	globals: Pick<GlobalsReading, 'usage'>,
): RunOptions => ({
	programName: spec.name,
	brief: prose(spec.brief),
	description: prose(spec.description),
	// Closes the root's page and help's own; closedBy closes the rest.
	footer: closingOf(spec, 'root'),
	help: {
		command: { group: COMMANDS_SECTION },
		option: { names: HELP_FLAGS, group: FLAGS_SECTION },
	},
	usageLine: () => synopsisOver(globals.usage),
	showDefault: true,
	completion: { command: { group: COMMANDS_SECTION } },
	errorExitCode: REFUSED,
	onExit: code => {
		throw new Exit(code);
	},
});

/**
 * The help page at `path` in `tree` as `help` prints it, with no
 * context; one past an operand group keeps each operand after its
 * group's name.
 */
export async function helpPage<C extends Context>(
	options: RunOptions,
	{ program, commands }: Loaded<C>,
	path: readonly string[],
	write: (line: string) => void,
) {
	const landed = landing(commands, path);
	if (landed.operands.length > 0) {
		write(await pageAcross(options, program, landed));
		return;
	}
	try {
		await runAsync(program, {
			...options,
			args: path.length === 0 ? ['--help'] : [HELP, ...path],
			contexts: [],
			stdout: write,
		});
	} catch (error) {
		if (!(error instanceof Exit)) throw error;
	}
}

/**
 * The usage at `path`, to `write`: its help page's first paragraph,
 * less the brief the root opens on.
 */
export async function usageLine<C extends Context>(
	options: RunOptions,
	tree: Loaded<C>,
	path: readonly string[],
	write: (line: string) => void,
) {
	let page = '';
	await helpPage(options, tree, path, line => {
		page += line;
	});
	const lines = (page.split(PARAGRAPH_BREAK)[0] ?? '').split('\n');
	const usage = lines.findIndex(line => line.includes(USAGE_LABEL));
	write(lines.slice(Math.max(usage, 0)).join('\n'));
}

/**
 * `tree`'s parse of the run, Optique's error held for `misused`, which
 * writes the usage above it and the error less its hint.
 */
export async function parsedBy<C extends Context>(
	program: Program<C>,
	options: RunOptions,
	misused: (error: string, shown: string) => Promise<void>,
) {
	const held: string[] = [];
	try {
		return await runAsync(program, {
			contexts: [],
			...options,
			aboveError: 'none',
			stderr: line => isUsage(line) || held.push(line),
		});
	} catch (error) {
		if (error instanceof Exit && error.code === REFUSED)
			await misused(
				withoutHint(parseError(held)),
				withoutHint(held.splice(0).join('\n')),
			);
		throw error;
	} finally {
		for (const line of held) options.stderr?.(line);
	}
}
