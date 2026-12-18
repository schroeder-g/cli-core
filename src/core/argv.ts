import type { LogLevel } from '@logtape/logtape';
import type { Usage } from '@optique/core/usage';

import { landedAt, OPTIONS_END } from './landed.ts';

export const DRY_RUN_OPTION = '--dry-run';

export const CONFIG_OPTION = '--config';

export const JSON_OPTION = '--json';

export const YES_OPTION = '--yes';

export const ALL_OPTION = '--all';

export const VERSION_OPTION = '--version';

export const QUIET_FLAGS = ['-q', '--quiet'] as const;

export const VERBOSE_SHORT = '-v';

export const VERBOSE_LONG = '--verbose';

export const BASE_LEVEL: LogLevel = 'info';

/** The help option's spellings, the short one as every CLI has it. */
export const HELP_FLAGS = ['-h', '--help'] as const;

export const COMPLETION = 'completion';

export const HELP = 'help';

/** The root words cli-core keeps for commands of its own. */
export const RESERVED_WORDS = [HELP, COMPLETION] as const;

const VERBOSE_LEVELS: readonly LogLevel[] = [
	BASE_LEVEL,
	'debug',
	'trace',
];

/** Whether cli-core keeps `word`: the builder's leaf or a reserved word. */
export const isKept = (
	word: string | undefined,
	builderLeaf: string,
): boolean =>
	word === builderLeaf
	|| RESERVED_WORDS.some(reserved => reserved === word);

const isOption = (token: string) => token.startsWith('-');

const isQuiet = (token: string): boolean =>
	(QUIET_FLAGS as readonly string[]).includes(token);

const isVerbose = (token: string): boolean =>
	token === VERBOSE_LONG || /^-v+$/.test(token);

const isHelp = (token: string): boolean =>
	(HELP_FLAGS as readonly string[]).includes(token);

const isConfig = (token: string): boolean =>
	token === CONFIG_OPTION || token.startsWith(`${CONFIG_OPTION}=`);

/**
 * The globals a program opts into: `--json`, which asks for the result
 * alone, as JSON, and `--yes`, which answers every confirmation. Each
 * is on the context, false when the program declares none.
 */
export interface DeclaredGlobals {
	readonly json?: boolean;
	readonly yes?: boolean;
}

const isDeclared = (
	token: string,
	{ json, yes }: DeclaredGlobals,
): boolean =>
	(json === true && token === JSON_OPTION)
	|| (yes === true && token === YES_OPTION);

/** Whether `token` is an option the root takes under every command. */
export const isGlobal = (
	token: string,
	declared: DeclaredGlobals = {},
): boolean =>
	token === DRY_RUN_OPTION
	|| isDeclared(token, declared)
	|| isConfig(token)
	|| isQuiet(token)
	|| isVerbose(token)
	|| isHelp(token);

/** Whether an argv flags one of `names`: before any `--`, no value. */
export const flagged =
	(names: readonly string[]) =>
	(
		argv: readonly string[],
		valued: ReadonlySet<string> | undefined,
	): boolean => {
		for (let at = 0; at < argv.length; at++) {
			const token = argv[at] ?? '';
			if (token === OPTIONS_END) return false;
			if (names.includes(token)) return true;
			if (valued?.has(token) === true) at++;
		}
		return false;
	};

export const flagsHelp = flagged(HELP_FLAGS);

/** The tokens before `--`, the only ones the reader reads. */
export const beforeTerminator = (
	argv: readonly string[],
): readonly string[] =>
	argv.includes('--') ? argv.slice(0, argv.indexOf('--')) : argv;

const valuedNames = (terms: Usage): string[] =>
	terms.flatMap(term => {
		switch (term.type) {
			case 'option':
				return term.metavar === undefined ? [] : [...term.names];
			case 'exclusive':
				return term.terms.flatMap(valuedNames);
			case 'optional':
			case 'multiple':
			case 'sequence':
				return valuedNames(term.terms);
			default:
				return [];
		}
	});

/** Every option name in `usage` whose next token is its value. */
export const valuedOptions = (usage: Usage): ReadonlySet<string> =>
	new Set(valuedNames(usage));

/**
 * An argv read lexically, before or instead of the parse, knowing
 * which options take the next token as their value.
 */
export interface ArgvReader {
	/**
	 * The command words: every option, the value of a valued one, and
	 * `--` skipped.
	 */
	readonly words: (argv: readonly string[]) => string[];
	/**
	 * The words `landing` walks: `words`, with each `--` kept beside the
	 * one token after it, which it quotes as an operand.
	 */
	readonly landed: (argv: readonly string[]) => string[];
	/** The option tokens, a valued option's value included. */
	readonly optionTokens: (argv: readonly string[]) => string[];
	/**
	 * An argv of globals alone, with the value a valued one takes, which
	 * opens the builder on a terminal.
	 */
	readonly bare: (argv: readonly string[]) => boolean;
	/**
	 * The command words of an argv that carries nothing but them and the
	 * globals: no other option, no `--`. Empty for any other argv.
	 */
	readonly plainWords: (argv: readonly string[]) => string[];
	/**
	 * A help flag before `--`, never as a valued option's value, or the
	 * help command.
	 */
	readonly wantsHelp: (argv: readonly string[]) => boolean;
}

/** A reader of an argv, and the options whose next token is their value. */
export interface Reading {
	readonly read: ArgvReader;
	readonly valued: ReadonlySet<string>;
}

/**
 * The reader of a program's argv: `valued` names the options whose next
 * token is their value, and `declared` the globals the program opts
 * into, read as the root's own.
 */
export function argvReader(
	valued: ReadonlySet<string>,
	declared: DeclaredGlobals = {},
): ArgvReader {
	// A help flag asks for help, so it never leaves an argv bare or plain.
	const runsAsGiven = (token: string): boolean =>
		isGlobal(token, declared) && !isHelp(token);

	const words = (argv: readonly string[]): string[] => {
		const found: string[] = [];
		for (let i = 0; i < argv.length; i++) {
			const token = argv[i] ?? '';
			if (valued.has(token)) i++;
			else if (!isOption(token)) found.push(token);
		}
		return found;
	};

	const landed = (argv: readonly string[]): string[] =>
		landedAt(argv, valued).map(at => argv[at] ?? '');

	const isValue = (argv: readonly string[], at: number): boolean =>
		valued.has(argv[at - 1] ?? '');

	return {
		words,
		landed,
		optionTokens: argv =>
			argv.filter(
				(token, i) => isOption(token) || valued.has(argv[i - 1] ?? ''),
			),
		bare: argv =>
			words(argv).length === 0
			&& argv.every(
				(token, at) => runsAsGiven(token) || isValue(argv, at),
			),
		plainWords: argv =>
			argv.every(
				(token, at) =>
					!isOption(token) || runsAsGiven(token) || isValue(argv, at),
			)
				? words(argv)
				: [],
		// Help shows static defaults and reads no source; and under Optique
		// 1.3.6 a registered context annotates a group's undefined state
		// into an object its `or` cannot render help from ("{} is not
		// iterable").
		wantsHelp: argv =>
			flagsHelp(argv, valued) || words(argv)[0] === HELP,
	};
}

/**
 * The file the first `--config FILE` or `--config=FILE` names, read
 * lexically, for a run that skips the parse.
 */
export const configFromArgv = (
	argv: readonly string[],
): string | undefined => {
	const tokens = beforeTerminator(argv);
	const at = tokens.findIndex(isConfig);
	const token = tokens[at];
	if (token === undefined) return undefined;
	return token === CONFIG_OPTION
		? tokens[at + 1]
		: token.slice(CONFIG_OPTION.length + 1);
};

/**
 * The level the globals name, read lexically for what is logged before
 * the parse; the parsed value replaces it afterwards.
 */
export function levelFromArgv(argv: readonly string[]): LogLevel {
	let verbose = 0;
	for (const token of argv) {
		if (token === '--') break;
		if (isQuiet(token)) return 'error';
		if (token === VERBOSE_LONG) verbose++;
		else if (isVerbose(token)) verbose += token.length - 1;
	}
	return (
		VERBOSE_LEVELS[Math.min(verbose, VERBOSE_LEVELS.length - 1)]
		?? BASE_LEVEL
	);
}
