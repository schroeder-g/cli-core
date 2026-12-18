import {
	beforeTerminator,
	COMPLETION,
	DRY_RUN_OPTION,
	flagsHelp,
	isKept,
} from '../argv.ts';
import type { ArgvReader, Reading } from '../argv.ts';
import { landing } from '../tree/landing.ts';
import type { Landing } from '../tree/landing.ts';
import type { CommandParser, Context } from '../command.ts';
import { landedAt, OPTIONS_END } from '../landed.ts';
import type { Purpose, LandedWord, Routed } from '../spec.ts';

/** `argv` less its first `count` `--` and the word each quotes. */
const unquoted = (argv: readonly string[], count: number): string[] => {
	const kept: string[] = [];
	let left = count;
	for (let i = 0; i < argv.length; i++) {
		if (left > 0 && argv[i] === OPTIONS_END) {
			left--;
			i++;
		} else kept.push(argv[i] ?? '');
	}
	return kept;
};

/**
 * A `--` that quotes an operand ends no options: `argv` less each such
 * `--` and its word, so a help flag past them still asks for help. The
 * operand walk starts past the first `lead` landed words, which no
 * command names.
 */
export const unquotedOf = <C extends Context>(
	commands: readonly CommandParser<C>[],
	read: ArgvReader,
	argv: readonly string[],
	lead = 0,
): string[] =>
	unquoted(
		argv,
		landing(commands, read.landed(argv).slice(lead)).operands.filter(
			({ quoted }) => quoted,
		).length,
	);

/** An argv read once over one loaded tree, for every reader to share. */
export interface ReadArgv<C extends Context> {
	readonly argv: readonly string[];
	readonly commands: readonly CommandParser<C>[];
	readonly reading: Reading;
	readonly landed: readonly string[];
	readonly landing: Landing<C>;
	/** As `unquotedOf` reads it with no lead. */
	readonly unquoted: readonly string[];
}

export function readArgv<C extends Context>(
	commands: readonly CommandParser<C>[],
	reading: Reading,
	argv: readonly string[],
): ReadArgv<C> {
	const landed = reading.read.landed(argv);
	const at = landing(commands, landed);
	return {
		argv,
		commands,
		reading,
		landed,
		landing: at,
		unquoted: unquoted(
			argv,
			at.operands.filter(({ quoted }) => quoted).length,
		),
	};
}

export const asksDryRun = (options: readonly string[]): boolean =>
	options.includes(DRY_RUN_OPTION);

/**
 * A help flag past a quoting `--` leaves `purpose` a run, so the
 * options are checked for one too. `valued` names the options whose
 * value is never a flag.
 */
export const screensOn = (
	purpose: Purpose,
	options: readonly string[],
	onTerminal: boolean,
	valued?: ReadonlySet<string>,
): boolean =>
	purpose === 'run'
	&& onTerminal
	&& !asksDryRun(options)
	&& !flagsHelp(options, valued);

interface RoutedFrom<C extends Context> {
	/** The argv the program's `words` hook is handed. */
	readonly argv: readonly string[];
	/** The top-level commands, each route a stand-in. */
	readonly commands: readonly CommandParser<C>[];
	readonly reader: Reading;
	readonly builderLeaf: string;
	readonly purpose: Purpose;
	readonly onTerminal: boolean;
}

/** Each `--` is left out, and the word after it marked `quoted`. */
const landedWords = (
	argv: readonly string[],
	valued: ReadonlySet<string>,
): LandedWord[] => {
	const found: LandedWord[] = [];
	const stands = landedAt(argv, valued);
	for (let i = 0; i < stands.length; i++) {
		const at = stands[i] ?? 0;
		const quoted = argv[at] === OPTIONS_END;
		// A trailing `--` keeps no token, so lands nothing.
		const kept = quoted ? stands[++i] : at;
		if (kept !== undefined)
			found.push({ word: argv[kept] ?? '', at: kept, quoted });
	}
	return found;
};

/**
 * Quoting `--` are counted past the lead: neither `help` nor the
 * builder's leaf is among `commands`, so a walk from the first word
 * would land no operand behind either and remove no quoting `--`.
 */
export function routedOf<C extends Context>({
	argv,
	commands,
	reader: { read, valued },
	builderLeaf,
	purpose,
	onTerminal,
}: RoutedFrom<C>): Routed {
	const landed = landedWords(argv, valued);
	const [first] = landed;
	// A kept word leads, but never `completion`, which a run of `words`
	// does not lead with.
	const lead =
		first
		&& !first.quoted
		&& first.word !== COMPLETION
		&& isKept(first.word, builderLeaf)
			? 1
			: 0;
	const options = read.optionTokens(
		beforeTerminator(unquotedOf(commands, read, argv, lead)),
	);
	return {
		purpose,
		landed,
		lead,
		options,
		screens: screensOn(purpose, options, onTerminal, valued),
	};
}
