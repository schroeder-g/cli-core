import {
	beforeTerminator,
	COMPLETION,
	DRY_RUN_OPTION,
	flagsHelp,
	isKept,
} from './argv.ts';
import type { ArgvReader, Reading } from './argv.ts';
import { landing } from './tree/landing.ts';
import type { CommandParser, Context } from './command.ts';
import { landedAt, OPTIONS_END } from './landed.ts';
import type { Purpose } from './tree/routes.ts';

/** A word routing landed on, where it stands in the argv it read. */
export interface LandedWord {
	/** The word, a quoting `--` left out. */
	readonly word: string;
	/** Its index in the argv, past the `--` that quotes it. */
	readonly at: number;
	/**
	 * Whether a `--` stands before it: one that quotes it as an operand,
	 * or one that ends the options.
	 */
	readonly quoted: boolean;
}

/**
 * What routing read of the argv `words` is handed: under a completion
 * request, the words between the shell and the word being completed.
 * It reads the options the program knows before any route loads, so a
 * leaf a route loads has its valued options read as flags and their
 * values landed as words.
 */
export interface Routed {
	/** What the run asks, read from the whole argv as handed in. */
	readonly purpose: Purpose;
	/**
	 * Each word the command words land on, in order: every word but an
	 * option and a valued option's value, each `--` left out and the
	 * token after it kept as quoted. Past a `--` that ends the options,
	 * the token after it lands as quoted and a later token starting with
	 * `-` lands in neither `landed` nor `options`; the argv `words` is
	 * handed still holds it.
	 */
	readonly landed: readonly LandedWord[];
	/**
	 * How many landed words cli-core consumes before the command words: 1
	 * where the first is `help` or the builder's leaf, unquoted, else 0.
	 */
	readonly lead: number;
	/**
	 * The option tokens before the options end, a valued option's value
	 * among them, each `--` that quotes an operand and its word left out.
	 */
	readonly options: readonly string[];
	/**
	 * Whether a group's screen would open: a run, on a terminal, with no
	 * `--dry-run` and no help flag among `options`. It does not ask
	 * whether the words name a group with a screen, so it is true for a
	 * leaf's run on a terminal too.
	 */
	readonly screens: boolean;
}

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
