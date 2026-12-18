import type { LogLevel } from '@logtape/logtape';
import { Readable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';

import { merge, object, or } from '@optique/core/constructs';
import type { SourceContext } from '@optique/core/context';
import { bash, fish, nu, pwsh, zsh } from '@optique/core/completion';
import type { DocFragment } from '@optique/core/doc';
import type { Message } from '@optique/core/message';
import {
	map,
	multiple,
	optional,
	withDefault,
} from '@optique/core/modifiers';
import type { FluentParser } from '@optique/core/modifiers';
import type { Mode, Parser } from '@optique/core/parser';
import {
	argument,
	command,
	constant,
	flag,
	option,
} from '@optique/core/primitives';
import { extractOptionNames } from '@optique/core/usage';
import { string } from '@optique/core/valueparser';
import type { ValueParser } from '@optique/core/valueparser';
import { verbosity } from '@optique/logtape';
import { runAsync } from '@optique/run';
import type { RunOptions } from '@optique/run';
import { noop } from 'es-toolkit/function';
import { isEqual } from 'es-toolkit/predicate';

import { copyOf, overriding } from '../args/copy.ts';
import { openBuilder } from '../builder/index.ts';
import { form, place } from '../builder/fields.ts';
import { operandsAsked } from '../builder/operands.ts';
import type { Place } from '../builder/fields.ts';
import { runPlan } from '../process/run.ts';
import { offeringFlags } from './completion.ts';
import { pageAcross, unexpected, unplaced } from './operand-help.ts';
import {
	COMMANDS_SECTION,
	FLAGS_SECTION,
	section,
	synopsisOver,
	VARIABLES_SECTION,
} from './synopsis.ts';
import type { CoreViews, Present, Views } from '../ui/screen.ts';
import { presenter } from '../ui/views.ts';
import {
	argvReader,
	ALL_OPTION,
	BASE_LEVEL,
	COMPLETION,
	CONFIG_OPTION,
	configFromArgv,
	DRY_RUN_OPTION,
	flagged,
	flagsHelp,
	HELP,
	HELP_FLAGS,
	isGlobal,
	isKept,
	JSON_OPTION,
	levelFromArgv,
	QUIET_FLAGS,
	valuedOptions,
	VERBOSE_LONG,
	VERBOSE_SHORT,
	VERSION_OPTION,
	YES_OPTION,
} from './argv.ts';
import type { ArgvReader, DeclaredGlobals } from './argv.ts';
import {
	builders,
	commandAt,
	isBuilt,
	isGroup,
	isRoute,
	isTolerant,
	landing,
	membersOf,
	namesOf,
	PARAGRAPH_BREAK,
	paragraphs,
	scopeOf,
	screenAt,
	standIn,
} from './builders.ts';
import type { Landing } from './builders.ts';
import { doc, isAction, nameOf, prose } from './command.ts';
import type {
	Awaitable,
	Command,
	CommandBuilders,
	CommandParser,
	Context,
	Invocation,
	Member,
	RunningProgram,
	Screen,
	Tolerated,
} from './command.ts';
import { CONFIG_FILE_DESCRIPTION } from './config.ts';
import type {
	Config,
	LoadedConfig,
	VariableDescription,
} from './config.ts';
import {
	assertKept,
	declaredRecords,
	declareWhole,
	described,
	leafLines,
	matching,
	VERSION_FLAG,
} from './describe.ts';
import { assertDistinct, declareEffects } from './effects.ts';
import { overEntries } from './marks.ts';
import type { Whole } from './describe.ts';
import { Failure, Refusal, UsageError } from './errors.ts';
import { shellLine } from './plan.ts';
import { Exit, EXIT_CODES, exitCode, FAILED, REFUSED } from './exit.ts';
import type { ExitMeaning } from './exit.ts';
import { groupNameAt, landedAt, wordAt } from './landed.ts';
import { leavesOf, spelled } from './leaves.ts';
import type { Leaf } from './leaves.ts';
import { configureLogging } from './logging.ts';
import { lineReader } from './prompt.ts';
import { readOperands, scopedAt } from './scopes.ts';
import { goesBefore } from './operands.ts';
import {
	commandsNear,
	isSecretEntry,
	isWithin,
	optionsOf,
	refusalOf,
	siteKey,
	wordsTaken,
	withoutHint,
} from './spelling.ts';
import type { Known, Options, RefusedRun } from './spelling.ts';
import { assertFallback, fallenBack, isRootWord } from './fallback.ts';
import type {
	Fallback,
	FallbackNote,
	FallbackRun,
} from './fallback.ts';
import {
	asksDryRun,
	routedOf,
	unquoted,
	unquotedOf,
} from './routed.ts';
import type { Reading, Routed } from './routed.ts';
import { assertRoutes, isRouted, routed } from './routes.ts';
import type { Purpose } from './routes.ts';
import type { Streams } from './streams.ts';
import {
	asksCompletion,
	COMPLETION_BUDGET,
	surroundedBy,
} from './surroundings.ts';
import type { CompletionSpec } from './surroundings.ts';
import { invocationOf, reading } from './resolve.ts';
import type { WordsRead } from './resolve.ts';
import { disposeState, programRun } from './run.ts';
import type { ProgramRun, StateFactory } from './run.ts';
import { interactive, streamsContext } from './terminal.ts';
import { visibleText } from './text.ts';
import { writersOver } from './writers.ts';
import type { Environment } from './xdg.ts';

/** What separates a help page's usage from the paragraphs under it. */
const USAGE_LABEL = 'Usage:';

/** What the globals ask of a leaf's run, as its context carries it. */
type Asked = Pick<Context, 'dryRun' | 'json' | 'yes'>;

/** The leaf that opens the builder, unless the program names another. */
export const BUILDER = 'i';

const DETAIL_INDENT = '  ';

const TRY_LABEL = 'Try: ';

const VERSION_COMMAND = 'version';

const HELP_ASIDES: readonly string[] = [
	JSON_OPTION,
	ALL_OPTION,
	...HELP_FLAGS,
];

// Optique builds its completion command inside a run and exports none
// of it: these are its shells and its page's words, held to that page
// by a test.
const COMPLETION_SHELLS = [bash, fish, nu, pwsh, zsh].map(
	({ name }) => name,
);

const COMPLETION_DESCRIPTION =
	'Generate shell completion script or provide completions.';

const COMPLETION_SHELL = `Shell type (${COMPLETION_SHELLS.join(', ')}). Generate completion script when used alone, or provide completions when followed by arguments.`;

const COMPLETION_ARGS =
	"Command line arguments for completion suggestions (used by shell integration; you usually don't need to provide this).";

const BUILDER_GROUP = 'The group to build a command at.';

/** What a refusal's text keeps as it is: the rest is shown as `\xNN`. */
const VISIBLE_SPACING = ['\n', '\t'];

const ERROR_LABEL = /^Error: /;

const NOTHING_ASKED: Asked = { dryRun: false, json: false, yes: false };

const LEFT_OUT = { word: undefined, value: undefined };

/** A `fill` only spells: what it asks is refused, and it reads no input. */
const ASKS_NOTHING: Pick<Context, 'prompt' | 'stdin'> = {
	prompt: () => Promise.reject(new Refusal('A fill asks nothing.')),
	stdin: Readable.from([]),
};

/** A refusal as the program reports it: its reason, detail and code. */
export interface RefusalReport {
	readonly message: string;
	readonly detail: readonly string[];
	readonly code: number;
	/** Optional so a report a program builds itself still type-checks. */
	readonly try?: readonly string[];
	/** Whether it is a usage error, Optique's or a `UsageError`. */
	readonly usage?: boolean;
}

/** What `--version` prints: the version, then any further fact. */
export type VersionReport = { readonly version: string } & Readonly<
	Record<string, string | boolean>
>;

/** What one run sets up, once its config is known to the loader. */
export interface Session<C extends Context> {
	/** Sources beside the config's, registered unless help is asked. */
	readonly contexts?: readonly SourceContext[];
	/**
	 * The run's context over what the runner owns, `root` included.
	 * Called only for a leaf about to plan, a screen about to open or
	 * the builder about to open, so help and completion never reach
	 * what it reads.
	 */
	context(base: Context): C;
}

/**
 * A program: its name, prose, globals, commands and hooks. `S` is the
 * state each run holds, which every hook is handed in its run.
 */
export interface ProgramSpec<C extends Context, T, S = undefined> {
	/** The program's name, as usage and the builder spell it. */
	readonly name: string;
	/** One line opening the root help, above its usage line. */
	readonly brief?: string;
	/** A paragraph after the root help's usage line, before its sections. */
	readonly description?: string;
	/** Text closing every help page, after its sections. */
	readonly footer?: string;
	/** The globals the program takes beside cli-core's own. */
	readonly globals?: DeclaredGlobals;
	/** What each exit code means, as help closes; `EXIT_CODES` by default. */
	readonly exits?: readonly ExitMeaning[];
	/**
	 * Writes a refusal to stderr one line per `write`; by default `error:
	 * <message>`, then its detail indented, control characters shown as
	 * text. cli-core writes the report's `Try: ` lines after it: a writer
	 * that prints them prints them twice. `run` is the outer run the
	 * refusal ends.
	 */
	readonly refusal?: (
		report: RefusalReport,
		write: (line: string) => void,
		run: ProgramRun<S>,
	) => void;
	/**
	 * The JSON document a refused `--json` run prints, in place of the
	 * default. `undefined` prints none; a throw or an answer JSON cannot
	 * hold prints the default. `thrown` is `undefined` for a parse
	 * refusal; `run` is the outer run the refusal ends.
	 */
	readonly refusalJson?: (
		report: RefusalReport,
		thrown: Refusal | undefined,
		run: ProgramRun<S>,
	) => unknown;
	/**
	 * The top-level commands, in help's order; a route stands in until
	 * the words name it.
	 */
	readonly commands: readonly Member<C>[];
	/** The leaf that opens the builder. */
	readonly builder?: string;
	/**
	 * What globals alone open on a terminal, with no dry run, in place of
	 * the builder: a `Screen<C, S>`, handed the run third. Written as a
	 * method, whose parameters TypeScript checks both ways, so a screen
	 * typed `Screen<C>`, over no state, still assigns, as on
	 * `0.2.0-next.9`.
	 */
	screen?(
		this: void,
		ctx: C,
		program: RunningProgram,
		run: ProgramRun<S>,
	): Awaitable<number>;
	/**
	 * The root the run's steps resolve against, located from the
	 * working directory; the working directory itself by default. It is
	 * called once per run, and only when the context is built, so help
	 * and completion never locate it; what it throws ends the run.
	 */
	readonly root?: (cwd: string) => string;
	/**
	 * Sets up a run over `config`, which answers the config loaded so
	 * far, and the outer run it serves.
	 *
	 * @deprecated Use `cli`, removed before `0.2.0`.
	 */
	readonly session: SessionFactory<C, T, S>;
	/** How its completion requests run: their budget and warm work. */
	readonly completion?: CompletionSpec;
	/**
	 * The line written to stderr, once, for a run a pick or a screen's
	 * request makes due: ahead of its first output after that, a prompt's
	 * question and a plan's first step among them, or as its action ends;
	 * an `Exit` thrown while it is still due drops it. `→ <name> <words>`
	 * by default.
	 */
	readonly completed?: (words: readonly string[]) => string;
	/**
	 * Where a root word naming no root command goes: looked up as the
	 * operand of one operand group.
	 */
	readonly fallback?: Fallback<C, unknown, S>;
	/**
	 * Rewrites each argv a caller hands in, globals included, before it
	 * is routed: `run`'s, a screen's `program.run` and the builder's
	 * assembled form, once each, never an argv cli-core derives. A
	 * completion request hands it the words between the shell and the
	 * word being completed, which stays as typed. `routed` is what
	 * routing read of the argv it is handed: the purpose, read from the
	 * argv as handed in, the words landed with their indexes there and
	 * their quoting, the lead cli-core consumes, the options, and whether
	 * a group's screen would open. A screen's and the builder's re-run
	 * hand it the run's globals as it rewrote them, so it must leave its
	 * own answer as it is. A `Refusal` it throws ends the run as a
	 * refusal; any other throw exits 1.
	 */
	readonly words?: (
		argv: readonly string[],
		run: ProgramRun<S>,
		routed: Routed,
	) => readonly string[];
	/**
	 * `false` prints `Find a command: <name> help <word>` on no help page
	 * and after no refusal, and `Every command: …` on no root page;
	 * `help <word>` and `help --all` still answer.
	 */
	readonly search?: false;
	/**
	 * What `--version` answers as a root option, before any command word:
	 * one `key: value` line per fact, `version` first, or the object
	 * under `--json`. It runs ahead of the session, the context and the
	 * config. A program with none refuses `--version`.
	 */
	readonly version?: () => Awaitable<VersionReport>;
}

/**
 * What sets up one run: the spec's, or a caller's over it. Each inner
 * run that sets up its own calls it, handed the outer run; a screen's
 * `program.run` and the builder's run reuse the session they opened in.
 */
export type SessionFactory<
	C extends Context,
	T,
	S = undefined,
> = (given: {
	readonly config: () => T;
	readonly run: ProgramRun<S>;
}) => Session<C>;

export interface RunProgramOptions<
	C extends Context,
	T,
	S = undefined,
> extends Partial<Streams> {
	/**
	 * The config loader, over the spec's: what `--config` named, or
	 * nothing.
	 */
	readonly load?: (path: string | undefined) => LoadedConfig<T>;
	/** The tree, over the spec's, as the fixtures run under one. */
	readonly program?: Program<C>;
	readonly session?: SessionFactory<C, T, S>;
	/** The directory the root is located from, the process's by default. */
	readonly cwd?: string;
	/**
	 * The variables the run and its config read, the process's by
	 * default.
	 */
	readonly env?: Environment;
	/** The root, when the caller located it already, over the spec's. */
	readonly root?: string;
	/**
	 * When the run's request began, ms since the epoch; a completion
	 * request's budget counts from it. The run's own start by default.
	 */
	readonly startedAt?: number;
}

// A type literal, not an interface: merge() admits only values with an
// implicit index signature.
type BuilderRequest = {
	readonly builder: readonly string[];
};

/** What the globals parse to, beside the leaf or the builder request. */
type Globals = {
	readonly dryRun: boolean;
	readonly json: boolean;
	readonly yes: boolean;
	readonly config: string | undefined;
	readonly level: LogLevel;
};

/** The flag `name` where the program declares it, else always false. */
const optIn = (
	takes: boolean | undefined,
	name: `--${string}`,
	description: string,
): Parser<'sync', boolean, unknown> =>
	takes === true
		? option(name, { description: doc(description) })
		: constant(false);

const globalsOf = ({ json, yes }: DeclaredGlobals = {}) =>
	object({
		dryRun: option(DRY_RUN_OPTION, {
			description: doc('Print what would run and run nothing.'),
		}),
		json: optIn(json, JSON_OPTION, 'Print the result alone, as JSON.'),
		yes: optIn(yes, YES_OPTION, 'Answer yes to every confirmation.'),
		config: optional(
			option(CONFIG_OPTION, string({ metavar: 'FILE' }), {
				description: doc(CONFIG_FILE_DESCRIPTION),
			}),
		),
		level: withDefault(
			or(
				map(
					flag(...QUIET_FLAGS, {
						description: doc('Log errors only.'),
					}),
					(): LogLevel => 'error',
				),
				verbosity({
					short: VERBOSE_SHORT,
					long: VERBOSE_LONG,
					baseLevel: BASE_LEVEL,
				}),
			),
			BASE_LEVEL,
		),
	});

/**
 * The globals over a tree of leaves: the shape every program has. Help
 * lists the tree under Commands and the globals under Flags, after the
 * flags of the leaf it opened on.
 *
 * @public
 */
export function withGlobals<C extends Context>(
	tree: Parser<Mode, Command<C> | BuilderRequest, unknown>,
	declared?: DeclaredGlobals,
): Program<C> {
	return offeringFlags(
		merge(
			section(COMMANDS_SECTION, tree),
			section(FLAGS_SECTION, globalsOf(declared)),
		),
	);
}

/** @public */
export type Program<C extends Context> = FluentParser<
	'async',
	Globals & (Command<C> | BuilderRequest),
	Record<string | symbol, unknown>
>;

// The first pass hands the context what it parsed, or a partial value
// when it stopped short; only `--config` is read from it.
const configPath = (parsed: unknown): string | undefined => {
	const path = (parsed as { config?: unknown } | null | undefined)
		?.config;
	return typeof path === 'string' ? path : undefined;
};

/**
 * Whether `path`'s words name a group and nothing more: as its help
 * page `placed` them, or past an operand group, which no page places,
 * as they land.
 */
const namesGroup = <C extends Context>(
	commands: readonly CommandParser<C>[],
	placed: Place | undefined,
	path: readonly string[],
): boolean => {
	if (path.length === 0) return false;
	if (placed !== undefined)
		return (
			placed.path.length === path.length && placed.levels.length > 0
		);
	const { command, read } = landing(commands, path);
	return (
		read === path.length
		&& command !== undefined
		&& membersOf(command) !== undefined
	);
};

/** A program: its tree, its run and what routing reads of an argv. */
export interface DefinedProgram<
	C extends Context,
	T,
	R extends string = string,
	S = undefined,
> {
	/**
	 * The records its commands were configured with, in the order given;
	 * absent where they were given none.
	 */
	readonly records?: readonly R[];
	/**
	 * The tree and the builder's leaf under the globals, each route a
	 * stand-in.
	 */
	readonly build: () => Program<C>;
	/**
	 * The tree a run of `argv` parses: each route its words name
	 * loaded, and under `i GROUP…`, or globals alone on a terminal that
	 * open the builder, every command under the group it opens at.
	 */
	readonly tree: (
		argv: readonly string[],
		onTerminal?: boolean,
	) => Promise<Program<C>>;
	/**
	 * The one entry for the flag path, the builder and the tests: parses
	 * `argv`, then prints, runs or describes what the leaf planned.
	 */
	readonly run: (
		argv: readonly string[],
		opts?: RunProgramOptions<C, T, S>,
	) => Promise<number>;
	/** The argv as the stand-ins read it, before any route loads. */
	readonly reader: ArgvReader;
	/** The groups' names, as the builder's leaf completes them. */
	readonly groupNames: readonly string[];
}

/** The tree a run parses, and the top-level commands it holds. */
interface Loaded<C extends Context> {
	readonly program: Program<C>;
	readonly commands: readonly CommandParser<C>[];
}

/** A program's spec with what its runs share. */
interface Compiled<C extends Context, T, S = undefined> {
	readonly spec: ProgramSpec<C, T, S>;
	readonly config: Config<T>;
	/** The top-level commands, each route a stand-in. */
	readonly commands: readonly CommandParser<C>[];
	/** The tree for `argv`, each route it needs loaded. */
	readonly load: (
		argv: readonly string[],
		onTerminal: boolean,
	) => Promise<Loaded<C>>;
	/**
	 * What `argv`'s words ask of the commands they name, as `load` first
	 * reads them, before any route loads.
	 */
	readonly routing: (
		argv: readonly string[],
		onTerminal: boolean,
	) => { readonly purpose: Purpose };
	/** The argv as `routing` reads it, before any route loads. */
	readonly reader: Reading;
	/** The leaf that opens the builder. */
	readonly builderLeaf: string;
	/**
	 * The tree a description reads: every route under `words` loaded,
	 * once, so what `load` answered for the same `argv` is read again.
	 */
	readonly whole: (
		words?: readonly string[],
		argv?: readonly string[],
	) => Promise<Whole>;
	/**
	 * The whole tree a search reads, and the top-level commands that did
	 * not load, each left as its manifest tells it.
	 */
	readonly searched: () => Promise<
		Whole & { readonly unloaded: string[] }
	>;
}

/**
 * One outer run's lifetime: the program's, and the run every hook and
 * every inner run it starts is handed.
 */
type Running<C extends Context, T, S = undefined> = Compiled<
	C,
	T,
	S
> & {
	readonly run: ProgramRun<S>;
};

/** What a hook's caller reads: the spec, and the run the hook is handed. */
type Hooked<C extends Context, T, S> = Pick<
	Running<C, T, S>,
	'spec' | 'run'
>;

/** A spec less the hooks a run is handed to: what its helpers read. */
type Said<C extends Context> = Omit<
	ProgramSpec<C, unknown>,
	| 'refusal'
	| 'refusalJson'
	| 'session'
	| 'fallback'
	| 'words'
	| 'screen'
>;

/** What a program's runs share, its spec less the hooks. */
type Shared<C extends Context, T> = Omit<Compiled<C, T>, 'spec'> & {
	readonly spec: Said<C>;
};

/** The reader of an argv that knows the globals' options alone. */
const globalsReader = <C extends Context>({
	globals,
}: Said<C>): ArgvReader =>
	argvReader(valuedOptions(globalsOf(globals).usage), globals);

/**
 * The screen `argv` opens, and the words that open it: that of the
 * group its words name alone, at any depth and past any operand, with
 * no dry run and no listing asked.
 */
const screenOf = <C extends Context, S>(
	commands: readonly CommandParser<C>[],
	read: ArgvReader,
	argv: readonly string[],
):
	| { readonly screen: Screen<C, S>; readonly words: readonly string[] }
	| undefined => {
	const plain = unquotedOf(commands, read, argv);
	if (
		read.plainWords(plain).length === 0
		|| asksDryRun(read.optionTokens(plain))
		|| read.wantsHelp(plain)
	)
		return undefined;
	const words = read.landed(argv);
	const screen = screenAt<C, S>(commands, words);
	return screen === undefined ? undefined : { screen, words };
};

/**
 * `argv` with the alone verb of the operand group its words name put
 * after the operand typed, which is all they hold past the group's
 * name; none for any other argv.
 */
function aloneOf<C extends Context>(
	commands: readonly CommandParser<C>[],
	valued: ReadonlySet<string>,
	argv: readonly string[],
): string[] | undefined {
	const at = landedAt(argv, valued);
	const words = at.map(index => argv[index] ?? '');
	const { command, path, operands, read } = landing(commands, words);
	const alone = scopeOf(command)?.spec.alone;
	const typed = operands.at(-1);
	if (
		alone === undefined
		|| read !== words.length
		|| typed?.word === undefined
		|| typed.group.length !== path.length
	)
		return undefined;
	const after = (at.at(-1) ?? argv.length - 1) + 1;
	return [...argv.slice(0, after), alone, ...argv.slice(after)];
}

/**
 * Whether globals alone open the builder: on a terminal, unless a dry
 * run.
 */
const opensBuilder = (
	read: ArgvReader,
	argv: readonly string[],
	onTerminal: boolean,
) => onTerminal && !asksDryRun(read.optionTokens(argv));

const exitsOf = <C extends Context>(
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

const searchLine = <C extends Context>({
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

/** A refusal's reason after `label`, then its detail indented. */
const reportUnder =
	(label: string) =>
	(
		{ message, detail }: Pick<RefusalReport, 'message' | 'detail'>,
		write: (line: string) => void,
	) => {
		write(visibleText(`${label}${message}`, VISIBLE_SPACING));
		for (const line of detail.flatMap(text => text.split('\n')))
			write(visibleText(`${DETAIL_INDENT}${line}`, VISIBLE_SPACING));
	};

/** The default report of a refusal: its reason, then its detail. */
const writeRefusal = reportUnder('error: ');

/** A usage error's report, under its usage, as Optique labels one. */
const writeUsageError = reportUnder('Error: ');

/** A refusal as `--json` answers it on stdout. */
const errorJson = ({
	message,
	detail,
	try: spellings = [],
}: RefusalReport) => ({
	error: message,
	...(detail.length === 0 ? {} : { detail }),
	...(spellings.length === 0 ? {} : { try: spellings }),
});

const leafOf = <C extends Context>({
	command,
}: Landing<C>): CommandParser<C> | undefined =>
	command === undefined || membersOf(command) !== undefined
		? undefined
		: command;

interface JsonPhase<C extends Context> {
	readonly valued?: ReadonlySet<string>;
	readonly landed?: Landing<C>;
	readonly parsed?: boolean;
}

const flagsJson = flagged([JSON_OPTION]);

const flagsAll = flagged([ALL_OPTION]);

const flagsVersion = flagged([VERSION_OPTION]);

const switchesJson = <C extends Context>(
	leaf: CommandParser<C> | undefined,
): boolean =>
	leaf !== undefined
	&& extractOptionNames(leaf.usage, true).has(JSON_OPTION)
	&& !valuedOptions(leaf.usage).has(JSON_OPTION);

/** The one reader of whether a run asks for JSON. */
const asksJson = <C extends Context>(
	spec: Said<C>,
	argv: readonly string[],
	{ valued, landed, parsed }: JsonPhase<C> = {},
): boolean => {
	const declared = spec.globals?.json === true;
	if (declared && parsed !== undefined) return parsed;
	const leaf = landed === undefined ? undefined : leafOf(landed);
	return (declared || switchesJson(leaf)) && flagsJson(argv, valued);
};

interface RefusalWriters {
	readonly out: (line: string) => void;
	readonly err: (line: string) => void;
}

const refusalDocument = <C extends Context, T, S>(
	{ spec: { refusalJson }, run }: Hooked<C, T, S>,
	report: RefusalReport,
	thrown?: Refusal,
): string | undefined => {
	const own = () => JSON.stringify(errorJson(report));

	if (refusalJson === undefined) return own();
	try {
		// Nothing is the text of `undefined`, whatever the signature says.
		return JSON.stringify(refusalJson(report, thrown, run)) as
			| string
			| undefined;
	} catch {
		return own();
	}
};

/** The `Try: ` line of each spelling a refusal or its report holds. */
export const tryLines = ({
	try: spellings = [],
}: Pick<RefusalReport, 'try'>): string[] =>
	spellings.map(spelling => visibleText(`${TRY_LABEL}${spelling}`));

/** The one writer of a refusal's `Try: ` lines and JSON document. */
const reported = <C extends Context, T, S>(
	hooked: Hooked<C, T, S>,
	report: RefusalReport,
	json: boolean,
	write: RefusalWriters,
	thrown?: Refusal,
) => {
	for (const line of tryLines(report)) write.err(line);
	const document = json
		? refusalDocument(hooked, report, thrown)
		: undefined;
	if (document !== undefined) write.out(document);
};

/**
 * Reports `refusal` to stderr as the spec writes one, and as JSON to
 * stdout when `json`; answers its exit code.
 */
const refused = <C extends Context, T, S>(
	refusal: Refusal,
	hooked: Hooked<C, T, S>,
	json: boolean,
	write: RefusalWriters,
) => {
	const report: RefusalReport = {
		message: refusal.message,
		detail: refusal.detail,
		code: refusal.exitCode,
		try: refusal.try,
		usage: refusal instanceof UsageError,
	};
	(hooked.spec.refusal ?? writeRefusal)(report, write.err, hooked.run);
	reported(hooked, report, json, write, refusal);
	return report.code;
};

/** The exit code of what a run threw, a refusal reported by `refused`. */
const ended = <C extends Context, T, S>(
	error: unknown,
	hooked: Hooked<C, T, S>,
	json: boolean,
	write: RefusalWriters,
): number =>
	error instanceof Refusal
		? refused(error, hooked, json, write)
		: exitCode(error);

/** The names, aliases too, of the commands of the group at `group`. */
const verbsAt = <C extends Context>(
	commands: readonly CommandParser<C>[],
	group: readonly string[] | undefined,
): string[] => {
	const parser =
		group === undefined ? undefined : commandAt(commands, group);
	return parser === undefined
		? []
		: (membersOf(parser) ?? []).flatMap(member =>
				namesOf(member as CommandParser<never>),
			);
};

// `--version` is read ahead of the first command word alone, so it is
// spelled only for an option typed there that the root does not take.
const mistypesRoot = <C extends Context>(
	{ globals }: Said<C>,
	argv: readonly string[],
	[first]: readonly number[],
): boolean =>
	argv
		.slice(0, first)
		.some(token => token.startsWith('-') && !isGlobal(token, globals));

function refusedRun<C extends Context, T>(
	{ spec, builderLeaf }: Pick<Shared<C, T>, 'spec' | 'builderLeaf'>,
	{ program: { usage }, commands }: Pick<Whole, 'program' | 'commands'>,
	argv: readonly string[],
	landed: Landing<never>,
): RefusedRun | undefined {
	const valued = valuedOptions(usage);
	const stands = landedAt(argv, valued);
	if (isKept(argv[stands[0] ?? -1], builderLeaf)) return undefined;
	const leaf = leafOf(landed);
	const globals = globalsOf(spec.globals).usage;
	const read = new Map<string, Options>();
	const also = [
		...HELP_FLAGS,
		...(spec.version !== undefined && mistypesRoot(spec, argv, stands)
			? [VERSION_OPTION]
			: []),
	];
	return {
		program: spec.name,
		leaves: leavesOf(spec.commands),
		argv,
		valued,
		stands,
		landing: landed,
		leaf:
			leaf === undefined
				? undefined
				: // Past its name: a leaf's usage opens on the command itself.
					{ words: wordsTaken(leaf.usage.slice(1)) },
		verbs: verbsAt(commands, landed.operands.at(-1)?.group),
		options: path => {
			const key = siteKey(path);
			const at = commandAt(commands, path);
			const own =
				at === undefined || membersOf(at) !== undefined
					? undefined
					: at.usage;
			const found =
				read.get(key)
				?? optionsOf(
					[...(own ?? []), ...globals],
					also,
					// A routed leaf may be its stand-in, which reads nothing.
					own !== undefined && !isRouted(spec.commands, path),
				);
			read.set(key, found);
			return found;
		},
	};
}

/** What a run's refusal spells its operands from. */
interface Spelt<C extends Context> {
	readonly load: Compiled<C, unknown>['load'];
	/** The tree the run loaded, and where its words landed in it. */
	readonly tree: Loaded<C>;
	readonly landed: Landing<C>;
	/** Built for a `fill` alone: no context is, where none is declared. */
	readonly context: () => C;
}

/**
 * The context an operand's `fill` gets: scoped by each operand group
 * above its own, over the word the run typed there, else the one that
 * group's fill answered, else with the operand left out. No `resolve`
 * runs.
 */
async function scopedFor(
	commands: readonly CommandParser<never>[],
	site: readonly string[],
	words: ReadonlyMap<string, string>,
	base: Context,
): Promise<Context> {
	let scoped = base;
	for (const depth of site.keys()) {
		if (depth === 0) continue;
		const above = site.slice(0, depth);
		const spec = scopeOf(commandAt(commands, above))?.spec;
		if (spec === undefined) continue;
		const word = words.get(siteKey(above));
		const parsed =
			word === undefined
				? undefined
				: await spec.operand.value.parse(word);
		scoped = spec.over(
			scoped,
			parsed?.success === true
				? { word, value: parsed.value }
				: LEFT_OUT,
		);
	}
	return scoped;
}

/**
 * What is known of each operand group at `sites`, outermost first: its
 * verbs, and what its `fill` answers, a `Refusal` answering nothing. A
 * group under the command the run walked into is read from the run's
 * tree, and any other from one load of its route, by the run's loader.
 */
async function knownAt<C extends Context>(
	{ load, tree, landed, context }: Spelt<C>,
	sites: readonly (readonly string[])[],
	typed: ReadonlyMap<string, string>,
): Promise<Map<string, Known>> {
	const known = new Map<string, Known>();
	const words = new Map(typed);
	const trees = new Map([[landed.path[0], tree.commands]]);
	let base: Context | undefined;
	for (const site of sites) {
		const [top] = site;
		let commands = trees.get(top);
		if (commands === undefined) {
			const deepest = sites.findLast(other => other[0] === top) ?? site;
			({ commands } = await load(deepest, false));
			trees.set(top, commands);
		}
		const parser = commandAt(commands, site);
		const fill = scopeOf(parser)?.spec.operand.fill;
		const held = commands as readonly CommandParser<never>[];
		const answer =
			fill === undefined
				? undefined
				: await (async () => {
						base ??= { ...context(), ...ASKS_NOTHING };
						return fill(await scopedFor(held, site, words, base));
					})().catch((error: unknown) => {
						if (!(error instanceof Refusal)) throw error;
						return undefined;
					});
		if (answer !== undefined) words.set(siteKey(site), answer);
		known.set(siteKey(site), {
			fill: answer,
			verbs: verbsAt(commands, site),
		});
	}
	return known;
}

type Misused<C extends Context> = (
	tree: Loaded<C>,
	opened: readonly string[],
	refusal: Pick<RefusalReport, 'message' | 'detail' | 'try'>,
	shown?: string,
) => Promise<void>;

interface UsageRefusals<C extends Context> {
	readonly misused: Misused<C>;
	readonly unparsed: (
		tree: Loaded<C>,
		opened: readonly string[],
		landed: Landing<C>,
	) => (message: string, shown: string) => Promise<void>;
	readonly displaced: (
		tree: Loaded<C>,
		opened: readonly string[],
		landed: Landing<C>,
	) => Promise<number | undefined>;
	readonly refusedUsage: (
		tree: Loaded<C>,
		opened: readonly string[],
	) => (error: unknown) => Promise<number>;
}

function usageRefusals<C extends Context, T, S>(
	compiled: Pick<
		Running<C, T, S>,
		'spec' | 'builderLeaf' | 'load' | 'run'
	>,
	argv: readonly string[],
	options: RunOptions,
	write: RefusalWriters,
	json: () => boolean,
	context: () => C,
): UsageRefusals<C> {
	const misused: Misused<C> = async (tree, opened, refusal, shown) => {
		const { message, detail, try: spellings } = refusal;
		await usageLine(options, tree, opened, write.err);
		if (shown === undefined) writeUsageError(refusal, write.err);
		else write.err(shown);
		reported(
			compiled,
			{ message, detail, try: spellings, code: REFUSED, usage: true },
			json(),
			write,
			refusal instanceof Refusal ? refusal : undefined,
		);
	};

	/**
	 * `spellings` written, each operand the run left out filled that can
	 * be.
	 */
	const written = async (
		tree: Loaded<C>,
		landed: Landing<C>,
		{ wrong, spellings }: ReturnType<typeof refusalOf>,
	) => {
		const sites = new Map(
			spellings
				.flatMap(({ sites: passed }) => passed)
				.toSorted((a, b) => a.length - b.length)
				.map(group => [siteKey(group), group]),
		);
		const typed = new Map(
			landed.operands.flatMap(({ group, word }) =>
				word === undefined
				|| (wrong?.kind === 'verb' && wrong.site.group === group)
					? []
					: [[siteKey(group), word] as const],
			),
		);
		const known = await knownAt(
			{ load: compiled.load, tree, landed, context },
			[...sites.values()],
			typed,
		);
		return spellings.map(({ spell }) => spell(known));
	};

	return {
		misused,
		unparsed: (tree, opened, landed) => async (message, shown) => {
			const run = refusedRun(compiled, tree, argv, landed);
			if (run === undefined)
				return misused(tree, opened, { message, detail: [] }, shown);
			const read = refusalOf(run);
			const refusal = {
				message,
				detail: [],
				try: await written(tree, landed, read),
			};
			await (read.wrong?.kind === 'operand'
				? misused(tree, opened, {
						...refusal,
						message: goesBefore(read.wrong.site.metavar),
					})
				: misused(tree, opened, refusal, shown));
			const find = searchLine(compiled.spec);
			if (
				find !== undefined
				&& refusal.try.length === 0
				&& run.leaf === undefined
				&& run.stands[landed.read] !== undefined
			)
				write.err(find);
		},
		displaced: async (tree, opened, landed) => {
			if (
				landed.operands.at(-1)?.word === undefined
				|| leafOf(landed) !== undefined
			)
				return undefined;
			const run = refusedRun(compiled, tree, argv, landed);
			const read = run === undefined ? undefined : refusalOf(run);
			if (read?.wrong?.kind !== 'verb') return undefined;
			const error = unexpected(options, read.wrong.site.word);
			await misused(
				tree,
				opened,
				{
					message: parseError([error]),
					detail: [],
					try: await written(tree, landed, read),
				},
				error,
			);
			return REFUSED;
		},
		refusedUsage: (tree, opened) => async error => {
			if (!(error instanceof UsageError)) throw error;
			await misused(tree, opened, error);
			return error.exitCode;
		},
	};
}

/**
 * The words `help` asks about, as `landing` walks them; none where
 * `help` does not lead `argv`'s words. Given `asides`, none either
 * where `argv` holds an option beside them and the globals: that one
 * is help's to refuse.
 */
const helpWords = (
	read: ArgvReader,
	argv: readonly string[],
	asides?: readonly string[],
): string[] | undefined => {
	const [lead, ...words] =
		asides === undefined
			? read.landed(argv)
			: read.plainWords(argv.filter(token => !asides.includes(token)));
	return lead === HELP ? words : undefined;
};

// What `help` names is judged without parsing it, so the usage above an
// error is that of the command its words reach.
const reached = <C extends Context>(
	commands: readonly CommandParser<C>[],
	asked: readonly string[] | undefined,
	placed: { readonly path: readonly string[] } | undefined,
	landed: Landing<C>,
) =>
	asked === undefined
		? (placed?.path ?? landed.path)
		: landing(commands, asked).path;

// Optique writes its own usage above an invalid help command whatever
// aboveError says; the run writes the usage it reached instead.
const isUsage = (line: string) =>
	stripVTControlCharacters(line).startsWith('Usage:');

/** Optique's parse error, as it wrote it, plain and unlabelled. */
const parseError = (lines: readonly string[]) =>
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

/**
 * `help [<command path>] --json`'s path, where `argv` asks it: `--json`
 * a flag, `help` its lead word, and no option help does not take, which
 * is help's to refuse.
 */
const describedPath = (
	read: ArgvReader,
	argv: readonly string[],
	valued: ReadonlySet<string>,
): string[] | undefined =>
	flagsJson(argv, valued)
		? helpWords(read, argv, [JSON_OPTION])
		: undefined;

/** `program` closed for `argv`: the variables on the root's page alone. */
const closedFor = <C extends Context, T>(
	{ spec, config }: Pick<Shared<C, T>, 'spec' | 'config'>,
	program: Program<C>,
	argv: readonly string[],
	read = argvReader(valuedOptions(program.usage), spec.globals),
): Program<C> => {
	const atRoot =
		(helpWords(read, argv) ?? read.landed(argv)).length === 0;
	return closedBy(
		program,
		lists =>
			closingOf(spec, lists ? (atRoot ? 'root' : 'group') : 'leaf'),
		atRoot ? (config.variables ?? []) : [],
		atRoot && spec.version !== undefined,
	);
};

const leavesUnder = (
	{ commands }: Whole,
	path: readonly string[],
): Leaf[] => leavesOf(commands).filter(leaf => isWithin(leaf, path));

/**
 * The commands near what `words` name, each spelled whole with the
 * words after it where they reach a leaf. No word typed is printed: an
 * operand is its metavar.
 */
const nearSpellings = <C extends Context, T>(
	compiled: Pick<Shared<C, T>, 'spec' | 'builderLeaf'>,
	tree: Whole,
	words: readonly string[],
): string[] => {
	const { commands } = tree;
	const landed = landing(commands, words);
	const run = refusedRun(compiled, tree, words, landed);
	if (run === undefined) return [];
	const leaves = leavesOf(commands);
	const after = words.slice(landed.read + 1);
	const lines = commandsNear(run).map(near => {
		const asked = [...near.path, ...after];
		const reached = landing(commands, asked);
		const leaf =
			reached.read === asked.length
				? leaves.find(
						({ path }) => siteKey(path) === siteKey(reached.path),
					)
				: undefined;
		return spelled(compiled.spec.name, leaf ?? near);
	});
	return [...new Set(lines)];
};

/**
 * What `help <word>…` finds and `help --all` lists, as JSON or one line
 * a leaf. The text reads no leaf's page, so it runs no default.
 */
async function found<C extends Context, T, S>(
	compiled: Pick<
		Running<C, T, S>,
		'spec' | 'searched' | 'builderLeaf' | 'run'
	>,
	words: readonly string[],
	json: boolean,
	write: RefusalWriters,
): Promise<number> {
	const { spec, searched } = compiled;
	const tree = await searched();
	for (const command of tree.unloaded)
		write.err(`${spec.name}: ${command} does not load`);
	const leaves =
		words.length === 0
			? leavesOf(tree.commands)
			: matching(tree.commands, words);
	if (leaves.length === 0) {
		const records = declaredRecords(tree.commands);
		const none = new Refusal(`no command matches ${words.join(' ')}`, {
			detail:
				records.length === 0
					? []
					: [
							`Records a command reads or writes: ${records.join(', ')}`,
						],
			try: [
				...nearSpellings(compiled, tree, words),
				`${spec.name} ${HELP} ${ALL_OPTION}`,
			],
		});
		// The search is cli-core's own, so its JSON needs no declared --json.
		if (json) return refused(none, compiled, true, write);
		throw none;
	}
	if (json) write.out(JSON.stringify(await described(tree, leaves)));
	else for (const line of leafLines(spec.name, leaves)) write.out(line);
	return 0;
}

/** A run's reader of its argv, and the options it knows take a value. */
/**
 * What help answers ahead of Optique's page: the leaves under a command
 * path, as JSON or one line each, or those its words find. None, and
 * nothing loaded, for any other argv.
 */
async function helped<C extends Context, T, S>(
	compiled: Pick<
		Running<C, T, S>,
		'spec' | 'commands' | 'builderLeaf' | 'whole' | 'searched' | 'run'
	>,
	argv: readonly string[],
	{ commands }: Loaded<C>,
	{ read, valued }: Reading,
	write: RefusalWriters,
): Promise<number | undefined> {
	const { spec, whole } = compiled;
	// A `--` that quotes an operand ends no options: one past it counts.
	const options = unquotedOf(commands, read, argv);
	const json = flagsJson(options, valued);
	const words = helpWords(read, argv, HELP_ASIDES);
	if (words === undefined) {
		if (!json || !flagsHelp(options, valued)) return undefined;
		const stood = read.landed(argv);
		const tree = await whole(stood);
		const landed = landing(tree.commands, stood);
		if (landed.read < stood.length && leafOf(landed) === undefined)
			return undefined;
		write.out(
			JSON.stringify(
				await described(tree, leavesUnder(tree, landed.path)),
			),
		);
		return 0;
	}
	const [first] = words;
	if (first !== undefined && !isRootWord<C>(compiled, first))
		return found(compiled, words, json, write);
	const all = flagsAll(argv, valued);
	if (!json && !all) return undefined;
	if (first === undefined && !json)
		return found(compiled, [], json, write);
	const tree = await whole(words, argv);
	const landed = landing(tree.commands, words);
	if (landed.read < words.length) return undefined;
	const under = leavesUnder(tree, landed.path);
	if (json) write.out(JSON.stringify(await described(tree, under)));
	else for (const line of leafLines(spec.name, under)) write.out(line);
	return 0;
}

const completionStandIn = <C extends Context>(): CommandParser<C> => {
	const standIn = command(
		COMPLETION,
		object({
			shell: optional(
				argument(string({ metavar: 'SHELL' }), {
					description: doc(COMPLETION_SHELL),
				}),
			),
			args: multiple(
				argument(string({ metavar: 'ARG' }), {
					description: doc(COMPLETION_ARGS),
				}),
			),
		}),
		{ description: doc(COMPLETION_DESCRIPTION) },
	);
	declareEffects(standIn, {});
	return standIn as unknown as CommandParser<C>;
};

/** The streams `opts` injects, or the process's. */
const streamsOf = (opts: Partial<Streams>): Streams => ({
	stdin: opts.stdin ?? process.stdin,
	stdout: opts.stdout ?? process.stdout,
	stderr: opts.stderr ?? process.stderr,
});

/**
 * What every parse of `spec`'s argv shares: its prose, help and
 * completion.
 */
const sharedOptions = <C extends Context>(
	spec: Said<C>,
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
	usageLine: () => synopsisOver(globalsOf(spec.globals).usage),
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
async function helpPage<C extends Context>(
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
async function usageLine<C extends Context>(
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
function helpPastOperands<C extends Context>(
	commands: readonly CommandParser<C>[],
	{ read, valued }: Reading,
	argv: readonly string[],
): HelpAcross<C> | undefined {
	const words = read.landed(argv);
	const quotes = landing(commands, words).operands.filter(
		({ quoted }) => quoted,
	).length;
	if (!read.wantsHelp(unquoted(argv, quotes))) return undefined;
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
async function helpAcross<C extends Context>(
	options: RunOptions,
	tree: Loaded<C>,
	helping: HelpAcross<C>,
	write: RefusalWriters & {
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

/** Loads the tree a run parses at `argv`. */
type TreeLoader<C extends Context> = (
	argv: readonly string[],
) => Promise<Loaded<C>>;

/** The program a screen opened by one run reaches. */
function runningOf<C extends Context>({
	options,
	closed,
	builderLeaf,
	writeErr,
	tree,
	at,
	globals,
	again,
	build,
}: {
	readonly options: RunOptions;
	readonly closed: (
		program: Program<C>,
		argv: readonly string[],
	) => Program<C>;
	readonly builderLeaf: string;
	readonly writeErr: (line: string) => void;
	readonly tree: TreeLoader<C>;
	readonly at: readonly string[];
	/** The run's globals, which every argv it runs again carries. */
	readonly globals: readonly string[];
	/** Runs `argv`, globals and all, in the run's session. */
	readonly again: (argv: readonly string[]) => Promise<number>;
	/**
	 * Opens the builder over `loaded` at `path` and runs what it
	 * assembles.
	 */
	readonly build: (
		loaded: Loaded<C>,
		path: readonly string[],
	) => Promise<number>;
}): RunningProgram {
	const atPath = async (path: readonly string[]) => {
		const { program, commands } = await tree(path);
		const landed = landing(commands, path);
		return {
			program,
			commands,
			names: landed.path,
			found: landed.read === path.length ? landed.command : undefined,
		};
	};

	const page = async (path: readonly string[]) => {
		const asked = [HELP, ...path];
		const loaded = await tree(asked);
		return { ...loaded, program: closed(loaded.program, asked) };
	};

	const argv = (words: readonly string[]) => [...globals, ...words];

	return {
		at,
		argv,
		run: words => again(argv(words)),
		builder: async (path = []) =>
			build(await tree([builderLeaf, ...path]), path),
		builds: async path => {
			// Under the builder's leaf every route under the path loads.
			const { commands } = await tree([builderLeaf, ...path]);
			const found = commandAt(commands, path);
			return found !== undefined && isBuilt(found);
		},
		asks: async path => {
			const { program, commands, names, found } = await atPath(path);
			if (found === undefined || membersOf(found) !== undefined)
				return false;
			return (
				operandsAsked(commands, path).length > 0
				|| (await form(program, names)).some(field => field.required)
			);
		},
		help: async (path = []) =>
			helpPage(options, await page(path), path, writeErr),
		usage: async (path = []) =>
			usageLine(options, await page(path), path, writeErr),
	};
}

/** `attempt`, or `instead` with the message of the refusal it threw. */
const pastRefusal = <V>(
	attempt: () => V,
	instead: (message: string) => V,
): V => {
	try {
		return attempt();
	} catch (error) {
		if (!(error instanceof Refusal)) throw error;
		return instead(error.message);
	}
};

/**
 * How a tolerant leaf's run goes on past a refusal once `applies`: a
 * refused config falls back to the variables, else the defaults, and a
 * refused root to the working directory.
 */
function tolerance<T>(
	config: Config<T>,
	env: Environment,
	cwd: string,
	applies: () => boolean,
): {
	readonly context: () => Pick<Context, 'tolerated'>;
	readonly load: (attempt: () => LoadedConfig<T>) => LoadedConfig<T>;
	readonly locate: (attempt: () => string) => string;
} {
	let tolerated: Tolerated = {};

	const fallBack = (message: string): LoadedConfig<T> => {
		const variables = pastRefusal(
			() => config.loadVariables(env),
			() => undefined,
		);
		tolerated = {
			...tolerated,
			config: {
				message,
				readInstead: variables === undefined ? 'defaults' : 'variables',
			},
		};
		return (
			variables ?? {
				config: {},
				meta: undefined,
				value: config.defaults,
			}
		);
	};

	return {
		context: () => (applies() ? { tolerated } : {}),
		load: attempt =>
			applies() ? pastRefusal(attempt, fallBack) : attempt(),
		locate: attempt =>
			applies()
				? pastRefusal(attempt, message => {
						tolerated = { ...tolerated, root: message };
						return cwd;
					})
				: attempt(),
	};
}

/**
 * Plans over `ctx`, then runs the plan or the action, or describes the
 * action under a dry run it does not answer itself. `invocation`'s
 * completed line is written before a plan's first step, as an action
 * ends, and before any throw but an `Exit` is rethrown.
 */
async function performed<C extends Context>(
	{ plan, dryRun }: Command<C> & Pick<Asked, 'dryRun'>,
	ctx: C,
	{
		write,
		invocation,
	}: {
		readonly write: (line: string) => void;
		readonly invocation: Invocation;
	},
): Promise<number> {
	try {
		const result = await plan(ctx);
		if (!isAction(result)) {
			// A step's child writes past every writer.
			invocation.flush();
			return await runPlan(result, ctx);
		}
		if (
			dryRun
			&& result.readOnly !== true
			&& result.dryRun !== 'self'
		) {
			for (const line of result.describe(ctx.root)) write(line);
			// A description of no lines ends the action too.
			invocation.flush();
			return 0;
		}
		const code = await result.run(ctx);
		invocation.flush();
		return code;
	} catch (error) {
		// Any `Exit` drops the line, a cancel's and an `Exit(n)` alike.
		if (!(error instanceof Exit)) invocation.flush();
		throw error;
	}
}

/**
 * `tree`'s parse of the run, Optique's error held for `misused`, which
 * writes the usage above it and the error less its hint.
 */
async function parsedBy<C extends Context>(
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

/** The line `spec` writes before a run its resolvers completed. */
const completedLine = <C extends Context>(
	spec: Said<C>,
	words: readonly string[],
): string =>
	spec.completed?.(words) ?? `→ ${spec.name} ${shellLine(words)}`;

/**
 * A run's invocation of `argv`, and the line writers over its streams,
 * which write its completed line first when one is due.
 */
function announcing<C extends Context>(
	spec: Said<C>,
	argv: readonly string[],
	{
		stdout,
		stderr,
		env,
	}: Pick<ProgramRun, 'stdout' | 'stderr' | 'env'>,
	reentered: Reentered<C> | undefined,
) {
	const invocation = invocationOf(
		spec.name,
		argv,
		words => stderr.write(`${completedLine(spec, words)}\n`),
		reentered?.completes,
	);
	return {
		invocation,
		writers: writersOver({ stdout, stderr }, env, () =>
			invocation.flush(),
		),
	};
}

/**
 * The level a run logs at, the one cell its logging and its contexts
 * both read: logging starts at `start`, and `at` moves the cell,
 * reconfiguring logging only when the level changes.
 */
async function levelCell(
	start: LogLevel,
	write: (line: string) => void,
) {
	await configureLogging(start, write);
	let current = start;
	return {
		level: () => current,
		at: async (next: LogLevel) => {
			if (next === current) return;
			await configureLogging(next, write);
			current = next;
		},
	};
}

/**
 * A run's start: its invocation and writers, and its logging at the
 * level `argv`'s globals name, held in the cell answered as `logging`.
 */
async function starting<C extends Context>(
	spec: Said<C>,
	argv: readonly string[],
	run: Pick<ProgramRun, 'stdout' | 'stderr' | 'env'>,
	reentered?: Reentered<C>,
	typed = argv,
) {
	const announced = announcing(spec, argv, run, reentered);
	return {
		...announced,
		logging: await levelCell(
			levelFromArgv(typed),
			announced.writers.err,
		),
	};
}

/**
 * How a run over `commands` reads its words: whether a `--` ends the
 * options, quoting no operand, and where the leaf's own words start
 * and each operand on its path stands or goes.
 */
function wordsRead<C extends Context>(
	commands: readonly CommandParser<C>[],
	valued: ReadonlySet<string>,
): WordsRead {
	const landedIn = (argv: readonly string[]) => {
		const at = landedAt(argv, valued);
		const words = at.map(index => argv[index] ?? '');
		return { at, words, landed: landing(commands, words) };
	};

	return {
		ended: argv => {
			const { words, landed } = landedIn(argv);
			const quotes = landed.operands.filter(({ quoted }) => quoted);
			return words.filter(word => word === '--').length > quotes.length;
		},
		placed: argv => {
			const { at, landed } = landedIn(argv);
			// Each landed index mapped into the argv: a typed word past its
			// quoting `--`, one left out after its group's name.
			const operands = landed.operands.map(
				({ group, word, ...site }) => ({
					group,
					word,
					at:
						word === undefined
							? (at[groupNameAt(site)] ?? -1) + 1
							: (at[wordAt(site)] ?? argv.length),
				}),
			);
			// Words ending on a typed operand, a group's screen say, reached
			// no leaf: the last name read is that operand's group's.
			const last = landed.operands.at(-1);
			const named =
				last?.word !== undefined && wordAt(last) === landed.read - 1
					? groupNameAt(last)
					: landed.read - 1;
			const name = at[named];
			return {
				leafAt: name === undefined ? argv.length : name + 1,
				operands,
			};
		},
	};
}

/** What a run the builder or a screen starts again carries over. */
interface Reentered<C extends Context> {
	readonly loaded?: Loaded<C>;
	readonly session: Session<C>;
	readonly root: () => string;
	/** Whether the run prints its completed line, which no one typed. */
	readonly completes?: boolean;
}

/**
 * A completion request's command and shell, and the words after them,
 * the last the one being completed; none for an argv that asks none.
 */
const completionOf = (argv: readonly string[]) =>
	asksCompletion(argv)
		? { shell: argv.slice(0, 2), words: argv.slice(2) }
		: undefined;

/**
 * `attempt` over the writers of a run started over `argv`, logging at
 * the level its globals name and no completed line due, or the code
 * what it threw ends the run on, a refusal reported as `json` asks.
 */
async function attempted<C extends Context, T, S, V>(
	hooked: Hooked<C, T, S>,
	argv: readonly string[],
	json: boolean,
	attempt: (write: RefusalWriters) => Awaitable<V>,
): Promise<V | { readonly code: number }> {
	const { writers } = await starting(hooked.spec, argv, hooked.run);
	try {
		return await attempt(writers);
	} catch (error) {
		return { code: ended(error, hooked, json, writers) };
	}
}

/**
 * `argv` as the program's `words` rewrites it, or the code what it
 * threw ends the run on. A completion request's shell and the word it
 * completes are kept as typed.
 */
async function rewritten<C extends Context, T, S>(
	running: Running<C, T, S>,
	argv: readonly string[],
): Promise<
	{ readonly argv: readonly string[] } | { readonly code: number }
> {
	const { spec, run } = running;
	const { words } = spec;
	if (words === undefined) return { argv };
	const json = asksJson(spec, argv);
	// What the rewrite logs, or what it throws, goes where the run's does.
	return attempted(running, argv, json, () => {
		const onTerminal = interactive(run, 'screen');
		const { purpose } = running.routing(argv, onTerminal);
		const { commands, reader, builderLeaf } = running;

		// The view is over the argv `words` is handed.
		const handed = (given: readonly string[]) =>
			words(
				given,
				run,
				routedOf({
					argv: given,
					commands,
					reader,
					builderLeaf,
					purpose,
					onTerminal,
				}),
			);

		const completion = completionOf(argv);
		if (completion === undefined) return { argv: handed(argv) };
		return {
			argv: [
				...completion.shell,
				...handed(completion.words.slice(0, -1)),
				...completion.words.slice(-1),
			],
		};
	});
}

/**
 * One run of the argv a caller handed in, as `words` rewrites it, its
 * suggesters in the run's surroundings; the builder's argv runs again
 * under the program and the session it was assembled in, over the tree
 * it loaded unless the rewrite changed the argv.
 */
async function runWith<C extends Context, T, S>(
	running: Running<C, T, S>,
	given: readonly string[],
	opts: RunProgramOptions<C, T, S>,
	reentered?: Reentered<C>,
): Promise<number> {
	const rewrite = await rewritten(running, given);
	if ('code' in rewrite) return rewrite.code;
	const { argv } = rewrite;
	const carried =
		reentered === undefined || isEqual(argv, given)
			? reentered
			: { ...reentered, loaded: undefined };
	return surroundedBy(
		{
			env: running.run.env,
			cwd: running.run.cwd,
			budget: running.spec.completion?.budget ?? COMPLETION_BUDGET,
			request:
				carried === undefined && asksCompletion(argv)
					? {
							startedAt: opts.startedAt ?? Date.now(),
							warm: running.spec.completion?.warm,
						}
					: undefined,
		},
		() => noting(running, argv, opts, carried),
	);
}

/**
 * Where the run's fallback takes `argv`: the argv it runs instead, or
 * none, a note for its refusal left in `notes`.
 */
async function fellBack<C extends Context, T, S>(
	{ spec, builderLeaf, run }: Running<C, T, S>,
	argv: readonly string[],
	notes: FallbackNote<unknown>[],
	reading: Omit<FallbackRun<C, S>, 'globals' | 'builderLeaf' | 'run'>,
): Promise<string[] | undefined> {
	if (spec.fallback === undefined) return undefined;
	const fell = await fallenBack(
		spec.fallback,
		{ ...reading, globals: spec.globals, builderLeaf, run },
		argv,
	);
	if (fell !== undefined && 'note' in fell) notes.push(fell.note);
	return fell !== undefined && 'argv' in fell ? fell.argv : undefined;
}

/**
 * What `--version` answers where `argv` holds it as a root option,
 * before any command word and any `--`: none for another argv. It reads
 * `--json` and the log level from those root options alone.
 */
async function versioned<C extends Context, T, S>(
	{
		spec,
		commands,
		run,
	}: Pick<Running<C, T, S>, 'spec' | 'commands' | 'run'>,
	argv: readonly string[],
): Promise<number | undefined> {
	const valued = valuedOptions(globalsOf(spec.globals).usage);
	const [word = argv.length] = landedAt(argv, valued);
	const root = argv.slice(0, word);
	if (!flagsVersion(root, valued)) return undefined;
	const json = asksJson(spec, root, { valued });
	const { code } = await attempted(
		{ spec, run },
		root,
		json,
		async write => {
			if (spec.version === undefined)
				throw new Refusal(`${spec.name} declares no version`, {
					try: commands.some(command =>
						namesOf(command).includes(VERSION_COMMAND),
					)
						? [`${spec.name} ${VERSION_COMMAND}`]
						: [],
				});
			const {
				version,
				...further
			}: Record<string, string | boolean | undefined> =
				await spec.version();
			if (typeof version !== 'string')
				throw new Failure(`${spec.name}'s version answered no version`);
			if (json) write.out(JSON.stringify({ version, ...further }));
			else
				for (const [fact, value] of [
					['version', version],
					...Object.entries(further),
				])
					if (value !== undefined)
						write.out(visibleText(`${fact}: ${value}`));
			return { code: 0 };
		},
	);
	return code;
}

/**
 * `--version`'s answer, else `runIn`, then the note its fallback
 * explains, on stderr after the refusal it ended on.
 */
async function noting<C extends Context, T, S>(
	running: Running<C, T, S>,
	argv: readonly string[],
	opts: RunProgramOptions<C, T, S>,
	reentered?: Reentered<C>,
): Promise<number> {
	const notes: FallbackNote<unknown>[] = [];
	const code =
		(await versioned(running, argv))
		?? (await runIn(running, argv, opts, reentered, notes));
	const [note] = notes;
	const {
		spec: { fallback },
		run,
	} = running;
	if (code !== REFUSED || note === undefined || fallback === undefined)
		return code;
	run.stderr.write(`${fallback.explain(note, run)}\n`);
	return code;
}

/**
 * What a run builds its context from: the config it loads, once for the
 * flags and the session alike, its session and root, and the context.
 */
function contexts<C extends Context, T, S>(
	{ spec, config, run }: Running<C, T, S>,
	opts: RunProgramOptions<C, T, S>,
	reentered: Reentered<C> | undefined,
	{
		env,
		cwd,
		invocation,
		writers,
		prompts,
		level,
	}: {
		readonly env: Environment;
		readonly cwd: string;
		readonly invocation: Invocation;
		readonly writers: Pick<Context, 'out' | 'err' | 'colour'>;
		readonly prompts: { prompt(question: string): Promise<string> };
		/** The level the run logs at as each context is built. */
		readonly level: () => LogLevel;
	},
) {
	const { stdin, stdout, stderr } = run;
	// One load serves the configured flags and the session, so neither
	// can read a config the other did not.
	let current = config.defaults;
	// The file the spec's config reads, named before any load and
	// whether or not a load reads it.
	let configFile = config.fileOf(undefined, env);
	let tolerant = false;
	const past = tolerance(config, env, cwd, () => tolerant);

	const loadConfig = (parsed: unknown): LoadedConfig<T> => {
		const path = configPath(parsed);
		configFile = config.fileOf(path, env);
		const loaded = past.load(
			() => opts.load?.(path) ?? config.load(path, env),
		);
		current = loaded.value;
		return loaded;
	};

	const session =
		reentered?.session
		?? (opts.session ?? spec.session)({ config: () => current, run });

	let located = opts.root;

	const root =
		reentered?.root
		?? (() => {
			located ??= past.locate(() => (spec.root ?? (from => from))(cwd));
			return located;
		});

	/** The run's context, once the config is loaded. */
	const contextOf = ({ dryRun, json, yes }: Asked = NOTHING_ASKED): C =>
		session.context({
			root: root(),
			cwd,
			env,
			dryRun,
			json,
			yes,
			level: level(),
			configFile,
			stdin,
			stdout,
			stderr,
			...writers,
			invocation,
			// The question is the run's output, past the writers.
			prompt: question => {
				invocation.flush();
				return prompts.prompt(question);
			},
			...past.context(),
		});

	return {
		loadConfig,
		session,
		root,
		contextOf,
		/** The context over the config `argv` names, read lexically. */
		lexical: (argv: readonly string[]) => {
			loadConfig({ config: configFromArgv(argv) });
			return contextOf();
		},
		tolerate: (yes: boolean) => {
			tolerant = yes;
		},
	};
}

/**
 * A run's two re-entries, both in this run's session: `reenter` opens
 * the builder over `loaded` at `path` and runs the argv the builder
 * assembles, and `opening` calls a screen with its context and the
 * program the screen reaches.
 */
function reentries<C extends Context, T, S>({
	running,
	opts,
	argv,
	started: { invocation, writers },
	options,
	tree,
	made: { session, root, contextOf, lexical },
	typed,
}: {
	readonly running: Running<C, T, S>;
	readonly opts: RunProgramOptions<C, T, S>;
	readonly argv: readonly string[];
	/** The run's invocation, and its stderr line writer. */
	readonly started: {
		readonly invocation: Invocation;
		readonly writers: Pick<Context, 'err'>;
	};
	readonly options: RunOptions;
	readonly tree: TreeLoader<C>;
	/** The run's session, root, context and lexical context. */
	readonly made: {
		readonly session: Session<C>;
		readonly root: () => string;
		readonly contextOf: (asked?: Asked) => C;
		readonly lexical: (argv: readonly string[]) => C;
	};
	/** The argv's globals as the run reads them at the call. */
	readonly typed: () => readonly string[];
}) {
	const { spec, builderLeaf, run } = running;
	const { stdin, stdout, stderr } = run;

	// The builder's argv runs with the globals it was given, through
	// the program and the session this run already has. A context the
	// run cannot build refuses before the form opens.
	const reenter = async (
		loaded: Loaded<C>,
		read: ArgvReader,
		path: readonly string[],
	) => {
		contextOf();
		invocation.flush();
		const assembled = await openBuilder(
			spec.name,
			loaded.program,
			[...path],
			{ stdin, stdout, stderr },
			loaded.commands,
		);
		if (assembled === undefined) return 0;
		return runWith(
			running,
			[...read.optionTokens(argv), ...assembled],
			opts,
			{ loaded, session, root },
		);
	};

	// No parse precedes a screen, so its config is read lexically. Each
	// operand on its words scopes its context, as a verb's run would.
	const opening = async (
		screen: Screen<C, S>,
		read: ArgvReader,
		commands: readonly CommandParser<C>[] = [],
		words: readonly string[] = [],
	) => {
		const ctx = await scopedAt(commands, words, lexical(typed()));
		invocation.flush();
		return screen(
			ctx,
			runningOf({
				options,
				closed: (next, at) => closedFor(running, next, at),
				builderLeaf,
				writeErr: writers.err,
				tree,
				at: read.landed(invocation.words),
				globals: read.optionTokens(typed()),
				again: next =>
					runWith(running, next, opts, {
						session,
						root,
						completes: true,
					}),
				build: (loaded, path) => reenter(loaded, read, path),
			}),
			run,
		);
	};

	return { reenter, opening };
}

async function runIn<C extends Context, T, S>(
	running: Running<C, T, S>,
	argv: readonly string[],
	opts: RunProgramOptions<C, T, S>,
	reentered: Reentered<C> | undefined,
	notes: FallbackNote<unknown>[],
): Promise<number> {
	const { spec, config, commands, load, run } = running;
	const { stdin, stdout, stderr, env, cwd } = run;
	const onTerminal = interactive({ stdin, stdout, stderr }, 'screen');
	const prompts = lineReader(stdin, stderr);
	// The lexical level serves what is logged before the parse. Ahead of
	// the load each route is a stand-in, which knows its operand and none
	// of its options; `typed` is read again over the tree loaded.
	let typed = unquotedOf(commands, globalsReader(spec), argv);
	const started = await starting(spec, argv, run, reentered, typed);
	const { invocation, writers, logging } = started;
	const { out: writeOut, err: writeErr } = writers;

	const made = contexts(running, opts, reentered, {
		env,
		cwd,
		invocation,
		writers,
		prompts,
		level: logging.level,
	});
	const { loadConfig, session, contextOf, lexical, tolerate } = made;

	const options: RunOptions = {
		...sharedOptions(spec),
		args: argv,
		// Optique reads NO_COLOR only for the process's own stdout.
		colors: opts.stdout === undefined ? undefined : writers.colour.out,
		stdout: writeOut,
		stderr: writeErr,
		contextOptions: { load: loadConfig },
	};

	// Globals alone off a terminal, or a group and nothing more: the
	// help goes to stderr, exit 2.
	const usage = (tree: Loaded<C>, path: readonly string[]) =>
		helpPage(options, tree, path, writeErr).then(() => REFUSED);

	// The usage above an error is the one its help page opens with: the
	// root's synopsis, or the opened command's own grammar. Optique would
	// put the root's full grammar there, so the error is held until the
	// usage is out.
	const { misused, unparsed, displaced, refusedUsage } = usageRefusals(
		running,
		argv,
		options,
		writers,
		() => json,
		() => lexical(typed),
	);

	// Help is judged by the tree the run parses, so a lazy group's own
	// option takes a help flag as its value.
	const parse = (
		tree: Loaded<C>,
		read: ArgvReader,
		opened: readonly string[],
		landed: Landing<C>,
	) =>
		parsedBy(
			tree.program,
			read.wantsHelp(argv)
				? options
				: {
						...options,
						contexts: [
							config.context,
							streamsContext({ stdin, stdout, stderr }),
							...(session.contexts ?? []),
						],
					},
			unparsed(tree, opened, landed),
		);

	const tree = (next: readonly string[], terminal = false) =>
		opts.program === undefined
			? load(next, terminal)
			: Promise.resolve({ program: opts.program, commands });

	// `typed` is read at each call, since `runIn` reassigns it once the
	// tree loads.
	const { reenter, opening } = reentries({
		running,
		opts,
		argv,
		started,
		options,
		tree,
		made,
		typed: () => typed,
	});

	let json = asksJson(spec, argv);
	try {
		const loaded = reentered?.loaded ?? (await tree(argv, onTerminal));
		// The tree this run parses, its loaded groups' options included.
		const valued = valuedOptions(loaded.program.usage);
		const read = argvReader(valued, spec.globals);
		const program = closedFor(running, loaded.program, argv, read);
		const closed = { ...loaded, program };
		reading(invocation, wordsRead(loaded.commands, valued));
		// A `--` that quotes an operand ends no options: the globals typed
		// past it are the run's, as its parse would read them.
		typed = unquotedOf(loaded.commands, read, argv);
		await logging.at(levelFromArgv(typed));
		const fallen = await fellBack(running, argv, notes, {
			commands: loaded.commands,
			read,
			valued,
			onTerminal,
			context: () => lexical(typed),
		});
		if (fallen !== undefined)
			return await runIn(running, fallen, opts, reentered, notes);
		const reader = { read, valued };
		const told = await helped(running, argv, loaded, reader, writers);
		if (told !== undefined) return told;
		if (read.bare(argv)) {
			if (!opensBuilder(read, argv, onTerminal))
				return await usage(closed, []);
			return spec.screen === undefined
				? await reenter(loaded, read, [])
				: await opening(spec.screen, read);
		}
		const helping = helpPastOperands(loaded.commands, reader, argv);
		if (helping !== undefined)
			return await helpAcross(options, closed, helping, {
				...writers,
				misused,
				globals: spec.globals,
			});
		const landed = landing(loaded.commands, read.landed(argv));
		json = asksJson(spec, argv, { valued, landed });
		// Optique's page past an operand group would parse the operand.
		const placed =
			landed.operands.length > 0
				? undefined
				: await place(program, read.words(argv));
		const asked = helpWords(read, argv);
		const opened = reached(loaded.commands, asked, placed, landed);
		tolerate(isTolerant(commandAt(loaded.commands, opened)));
		// A verb in an operand's place is refused before the group's
		// screen opens, so the words read alike on and off a terminal.
		const stray = await displaced(closed, opened, landed);
		if (stray !== undefined) return stray;
		const path = read.plainWords(argv);
		const shown = onTerminal
			? screenOf<C, S>(loaded.commands, read, argv)
			: undefined;
		if (shown !== undefined)
			return await opening(
				shown.screen,
				read,
				loaded.commands,
				shown.words,
			).catch(refusedUsage(closed, opened));
		const alone = aloneOf(loaded.commands, valued, argv);
		if (alone !== undefined)
			return await runIn(running, alone, opts, reentered, notes);
		// The operand a screen would refuse is refused off a terminal too.
		if (namesGroup(loaded.commands, placed, path))
			return await readOperands(loaded.commands, path).then(
				() => usage(closed, path),
				refusedUsage(closed, opened),
			);
		const value = await parse(closed, read, opened, landed);
		json = asksJson(spec, argv, { valued, landed, parsed: value.json });
		await logging.at(value.level);
		// The words past the leaf, each `--` that quotes an operand kept.
		if ('builder' in value)
			return await reenter(loaded, read, read.landed(argv).slice(1));
		return await performed(value, contextOf(value), {
			write: writeOut,
			invocation,
		}).catch(refusedUsage(closed, opened));
	} catch (error) {
		return ended(error, running, json, writers);
	} finally {
		prompts.close();
	}
}

/**
 * A word of the builder's path, completed from the groups' names: any
 * word passes, as an operand may stand among them.
 */
function groupWord(
	groupNames: readonly string[],
): ValueParser<'sync', string> {
	return overriding(string({ metavar: 'GROUP' }), {
		*suggest(prefix: string) {
			for (const text of groupNames)
				if (text.startsWith(prefix)) yield { kind: 'literal', text };
		},
	});
}

/**
 * The leaf that opens the builder at the groups `groupNames` name. The
 * builder opens at a group, so a program of leaves alone has no builder
 * leaf: nothing for it to open at, and Optique refuses a choice over no
 * names.
 */
const builderOf = (
	builderLeaf: string,
	groupNames: readonly string[],
) =>
	groupNames.length === 0
		? []
		: [
				command(
					builderLeaf,
					object({
						builder: multiple(
							argument(groupWord(groupNames), {
								description: doc(BUILDER_GROUP),
							}),
						),
					}),
					{
						description: doc(
							'Build a command interactively, at a group.',
						),
					},
				),
			];

/**
 * A program over `config` and `spec`: its tree, with each lazy group's
 * placeholder or the group itself, and the run that parses an argv and
 * prints, runs or describes what the leaf planned. Each call's run
 * holds what `state` builds; `cli` alone defines a program, and holds a
 * state other than `undefined` to its factory.
 */
export function defineProgram<
	C extends Context,
	T,
	R extends string,
	S,
>(
	config: Config<T>,
	spec: ProgramSpec<C, T, S>,
	records: readonly R[] | undefined,
	state: StateFactory<S> | undefined,
): DefinedProgram<C, T, R, S> {
	const builderLeaf = spec.builder ?? BUILDER;
	assertRoutes(spec.commands);

	// Stands in for each route in help and completion; routing loads
	// what an argv's words name before it is parsed.
	const commands = spec.commands.map(member =>
		isRoute(member) ? standIn(member) : member,
	);

	assertKept(commands as unknown as Whole['commands'], records);

	const groupNames = commands.filter(isGroup).map(nameOf);
	assertFallback(spec.name, spec.fallback, commands);

	const builder = builderOf(builderLeaf, groupNames);

	/** The program over `held`, the root's own leaves among them. */
	const rooted = (
		held: readonly Parser<Mode, Command<C> | BuilderRequest, unknown>[],
	): Program<C> => {
		const [first, ...rest] = held;
		if (first === undefined)
			throw new Error(`${spec.name} declares no command`);
		return withGlobals<C>(or(first, ...rest), spec.globals);
	};

	const over = (members: readonly CommandParser<C>[]): Program<C> => {
		if (members.length === 0)
			throw new Error(`${spec.name} declares no command`);
		return rooted([...members, ...builder]);
	};

	for (const own of builder) declareEffects(own, {});

	const build = () => over(commands);

	const standing = valuedOptions(build().usage);

	const reader = argvReader(standing, spec.globals);

	/** What `argv`'s words ask of the commands they name, and the words. */
	const routing = (
		argv: readonly string[],
		onTerminal: boolean,
		read = reader,
	): {
		readonly purpose: Purpose;
		readonly words: readonly string[];
	} => {
		const completion = completionOf(argv);
		if (completion !== undefined) {
			const { words: typed } = completion;
			return {
				purpose: 'complete',
				words: helpWords(read, typed) ?? read.landed(typed),
			};
		}
		const asked = describedPath(reader, argv, standing);
		if (asked !== undefined)
			return { purpose: 'describe', words: asked };
		const help = helpWords(read, argv);
		if (help !== undefined) return { purpose: 'help', words: help };
		const words = read.landed(argv);
		const [head] = words;
		if (read.wantsHelp(argv)) return { purpose: 'help', words };
		if (head === builderLeaf)
			return { purpose: 'builder', words: words.slice(1) };
		if (
			head === undefined
			&& spec.screen === undefined
			&& opensBuilder(read, argv, onTerminal)
		)
			return { purpose: 'builder', words };
		return { purpose: 'run', words };
	};

	// What a load for a description answered, by the argv it was for.
	const loadedFor = new WeakMap<
		readonly string[],
		readonly CommandParser<C>[]
	>();

	const load = async (argv: readonly string[], onTerminal: boolean) => {
		const { purpose, words } = routing(argv, onTerminal);
		const loads = new Map<() => unknown, Promise<unknown>>();

		const walked = async (as: Purpose, read: readonly string[]) => {
			const loaded = await routed(spec.commands, read, {
				purpose: as,
				above: [],
				loads,
			});
			if (as === 'describe') loadedFor.set(argv, loaded);
			return { program: over(loaded), commands: loaded };
		};

		const tree = await walked(purpose, words);
		if (purpose !== 'help') return tree;
		// A help flag an option the walk loaded takes as its value asks
		// for none: the run loads what a run of its words loads.
		const again = routing(
			argv,
			onTerminal,
			argvReader(valuedOptions(tree.program.usage), spec.globals),
		);
		return again.purpose === 'help'
			? tree
			: walked(again.purpose, again.words);
	};

	const tree = async (argv: readonly string[], onTerminal = false) =>
		(await load(argv, onTerminal)).program;

	const wholeOf = (loaded: readonly CommandParser<C>[]): Whole => {
		// Optique adds its completion command to a run, never to the tree.
		const held = [...loaded, ...builder, completionStandIn<C>()];
		const commands = held as unknown as Whole['commands'];
		assertKept(commands, records);
		return {
			name: spec.name,
			...(spec.brief === undefined ? {} : { brief: spec.brief }),
			...(spec.description === undefined
				? {}
				: { description: spec.description }),
			core: commands.slice(loaded.length).map(nameOf),
			exits: exitsOf(spec),
			variables: config.variables ?? [],
			...(records === undefined ? {} : { records }),
			versioned: spec.version !== undefined,
			program: rooted(held),
			commands,
		};
	};

	const whole = async (
		words: readonly string[] = [],
		argv?: readonly string[],
	): Promise<Whole> =>
		wholeOf(
			(argv === undefined ? undefined : loadedFor.get(argv))
				?? (await routed(spec.commands, words, {
					purpose: 'describe',
					above: [],
				})),
		);

	const searched = async () => {
		const unloaded: string[] = [];
		const loaded = await Promise.all(
			spec.commands.map(async member => {
				const walk = (purpose: Purpose) =>
					routed([member], [], { purpose, above: [] });

				// One route that fails takes no other command's answer with it.
				return walk('describe').catch(() => {
					unloaded.push(isRoute(member) ? member.name : nameOf(member));
					return walk('help');
				});
			}),
		);
		return { ...wholeOf(loaded.flat()), unloaded };
	};

	const compiled = {
		spec,
		config,
		commands,
		load,
		routing,
		reader: { read: reader, valued: standing },
		builderLeaf,
		whole,
		searched,
	};

	// One run per call, which every inner run shares: its state is
	// disposed once the call's code is known, or as what it threw
	// passes.
	const run = async (
		argv: readonly string[],
		opts: RunProgramOptions<C, T, S> = {},
	): Promise<number> => {
		const running = {
			...compiled,
			run: programRun(
				{
					...streamsOf(opts),
					env: opts.env ?? process.env,
					cwd: opts.cwd ?? process.cwd(),
				},
				state,
			),
		};
		const code = await runWith(running, argv, opts).catch(
			async (error: unknown) => {
				await disposeState(running.run);
				throw error;
			},
		);
		const clean = await disposeState(running.run);
		return clean || code !== 0 ? code : FAILED;
	};

	const defined = {
		...(records === undefined ? {} : { records }),
		build,
		tree,
		run,
		reader,
		groupNames,
	};
	declareWhole(defined, whole);
	return defined;
}

/** No views of a program's own: cli-core's alone. */
export type NoViews = Readonly<Record<never, never>>;

/**
 * What a program registers beside its config: its own views, by the
 * names it presents them by. A name cli-core's own views hold is not
 * the program's to take.
 */
export interface CommandsOptions<
	V extends Views,
	R extends string = string,
> {
	readonly views?: V & { readonly [K in keyof CoreViews]?: never };
	/**
	 * Every record the program's leaves read and write, each once: a
	 * leaf that declares any other is refused as it is built, and the
	 * program's description lists them.
	 */
	readonly records?: readonly R[];
}

/**
 * The builders over the context `C`, and `present`, which draws a view
 * of cli-core's or of the program's by its name. A program is defined
 * by `cli`, whose kit holds these builders over its own context. The
 * second parameter, the config's type, is read by nothing here.
 */
export interface Commands<
	C extends Context,
	_T,
	V extends Views = NoViews,
	R extends string = string,
> extends CommandBuilders<C, R> {
	readonly present: Present<CoreViews & V>;
}

/** A program's config, waiting for the context its commands plan over. */
export interface ConfiguredCommands<
	T,
	V extends Views = NoViews,
	R extends string = string,
> {
	/**
	 * The builders and `present` over the context `C`: an operand
	 * group's verbs, say, which plan over the context its `over` gives
	 * them. `O` names the records, those `commands` was given unless it
	 * names fewer: a leaf of these builders declares no other, and their
	 * groups take no command built over others, so each `over` of one
	 * program names the same records. Named here alone, with no list
	 * given to `commands`, the records are a type and no value: nothing
	 * lists them and no leaf is refused as it is built.
	 */
	over<C extends Context = Context, O extends R = R>(): Commands<
		C,
		T,
		V,
		O
	>;
}

/**
 * The command builders and `present` over `config` and the views a
 * program registers, once `over` names the context: the config's type
 * and the views' come from them.
 */
export function commands<
	T,
	V extends Views = NoViews,
	const R extends string = string,
>(
	_config: Config<T>,
	{ views, records }: CommandsOptions<V, R> = {},
): ConfiguredCommands<T, V, R> {
	const present = presenter(views);
	const held = records === undefined ? undefined : [...records];
	if (held !== undefined) assertDistinct(held);
	return {
		over: <C extends Context = Context, O extends R = R>(): Commands<
			C,
			T,
			V,
			O
		> => ({
			// A leaf over fewer records is still held to the list given.
			...builders<C, O>(held as readonly O[] | undefined),
			present,
		}),
	};
}
