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

/**
 * `argv` less its first `count` `--`, each with the word it quotes as
 * an operand, so a help flag past them still asks for help.
 */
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
 * `argv` less each `--` that quotes an operand, and the word it quotes,
 * as the globals and the options are read. The operands are walked
 * from the landed word after the first `lead`, which no command names.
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

/**
 * An argv as a run reads it over one loaded tree, each reading taken
 * once: the words it lands on, where they land, and the argv less each
 * `--` that quotes an operand.
 */
export interface ReadArgv<C extends Context> {
	readonly argv: readonly string[];
	readonly commands: readonly CommandParser<C>[];
	readonly reading: Reading;
	readonly landed: readonly string[];
	readonly landing: Landing<C>;
	/** As `unquotedOf` reads it. */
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

/**
 * Whether `options` ask a dry run, which no screen and no builder opens
 * on.
 */
export const asksDryRun = (options: readonly string[]): boolean =>
	options.includes(DRY_RUN_OPTION);

/**
 * Whether a group's screen would open on a run of `purpose` with these
 * option tokens: a run, on a terminal, with no `--dry-run` and no help
 * flag. A help flag past a `--` that quotes an operand asks help of a
 * run, so the options are read for it as well as the purpose; `valued`
 * names the options whose value is never a flag.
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

/** What `routedOf` reads: the argv, and what routing read of it. */
interface RoutedFrom<C extends Context> {
	/** The argv `words` is handed. */
	readonly argv: readonly string[];
	/** The top-level commands, each route a stand-in. */
	readonly commands: readonly CommandParser<C>[];
	readonly reader: Reading;
	readonly builderLeaf: string;
	readonly purpose: Purpose;
	readonly onTerminal: boolean;
}

/**
 * Each word `argv` lands on, a `--` left out and the word it keeps
 * quoted.
 */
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
 * The routed view of `argv`. Its quoting `--` are counted past the
 * lead, as help past an operand counts them: neither `help` nor the
 * builder's leaf is among `commands`, so a walk from the first word
 * would land no operand behind either and remove no quoting `--`. Its
 * options are read over the rest of the argv, up to the options end.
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
	// The words cli-core keeps, but `completion`, which a run of `words`
	// never leads with.
	const lead =
		first !== undefined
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
