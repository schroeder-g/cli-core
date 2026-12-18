import { DRY_RUN_OPTION, HELP } from './argv.ts';
import type { ArgvReader } from './argv.ts';
import { landing } from './builders.ts';
import type { CommandParser, Context } from './command.ts';
import { landedAt, OPTIONS_END } from './landed.ts';
import type { Purpose } from './routes.ts';

/** A word routing landed on, where it stands in the argv it read. */
export interface LandedWord {
	/** The word, a quoting `--` left out. */
	readonly word: string;
	/** Its index in the argv, past the `--` that quotes it. */
	readonly at: number;
	/** Whether a `--` before it quotes it as an operand. */
	readonly quoted: boolean;
}

/**
 * What routing read of the argv `words` is handed: under a completion
 * request, the words between the shell and the word being completed.
 */
export interface Routed {
	/** What the run asks, read from the whole argv as handed in. */
	readonly purpose: Purpose;
	/**
	 * Each word the command words land on, in order: every word but an
	 * option and a valued option's value, each `--` left out and the word
	 * after it kept as quoted.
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
	 * `--dry-run`. It does not ask whether the words name a group with a
	 * screen, so it is true for a leaf's run on a terminal too.
	 */
	readonly screens: boolean;
}

/**
 * A reader of an argv, and the options whose next token it reads as
 * their value.
 */
export interface Reading {
	readonly read: ArgvReader;
	readonly valued: ReadonlySet<string>;
}

/**
 * `argv` less its first `count` `--`, each with the word it quotes as
 * an operand, so a help flag past them still asks for help.
 */
export const unquoted = (
	argv: readonly string[],
	count: number,
): string[] => {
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

/** How many of `words`, landed, a `--` quotes as an operand. */
const quotesIn = <C extends Context>(
	commands: readonly CommandParser<C>[],
	words: readonly string[],
): number =>
	landing(commands, words).operands.filter(({ quoted }) => quoted)
		.length;

/**
 * `argv` less each `--` that quotes an operand, and the word it quotes,
 * as the globals and the options are read.
 */
export const unquotedOf = <C extends Context>(
	commands: readonly CommandParser<C>[],
	read: ArgvReader,
	argv: readonly string[],
): string[] => unquoted(argv, quotesIn(commands, read.landed(argv)));

/**
 * Whether `options` ask a dry run, which no screen and no builder opens
 * on.
 */
export const asksDryRun = (options: readonly string[]): boolean =>
	options.includes(DRY_RUN_OPTION);

/**
 * Whether a group's screen would open on a run of `purpose` with these
 * option tokens: a run, on a terminal, with no `--dry-run`. Help is
 * excluded by the purpose.
 */
export const screensOn = (
	purpose: Purpose,
	options: readonly string[],
	onTerminal: boolean,
): boolean => purpose === 'run' && onTerminal && !asksDryRun(options);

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
const landedIn = (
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
 * The routed view of `argv`. Its options are counted past the lead, as
 * help past an operand counts them: neither `help` nor the builder's
 * leaf is among `commands`, so a walk from the first word would land
 * no operand behind either and remove no quoting `--`.
 */
export function routedOf<C extends Context>({
	argv,
	commands,
	reader: { read, valued },
	builderLeaf,
	purpose,
	onTerminal,
}: RoutedFrom<C>): Routed {
	const landed = landedIn(argv, valued);
	const [first] = landed;
	const lead =
		first !== undefined
		&& !first.quoted
		&& (first.word === HELP || first.word === builderLeaf)
			? 1
			: 0;
	const plain = unquoted(
		argv,
		quotesIn(commands, read.landed(argv).slice(lead)),
	);
	const ended = plain.indexOf(OPTIONS_END);
	const options = read.optionTokens(
		ended === -1 ? plain : plain.slice(0, ended),
	);
	return {
		purpose,
		landed,
		lead,
		options,
		screens: screensOn(purpose, options, onTerminal),
	};
}
