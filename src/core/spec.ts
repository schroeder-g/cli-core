import type { LogLevel } from '@logtape/logtape';
import type { SourceContext } from '@optique/core/context';
import type { FluentParser } from '@optique/core/modifiers';
import type { ArgvReader, DeclaredGlobals } from './argv.ts';
import type {
	Awaitable,
	Command,
	Context,
	Member,
	Screen,
} from './command.ts';
import type { LoadedConfig } from './config.ts';
import type { Refusal } from './errors.ts';
import type { ExitMeaning } from './exit.ts';
import type { Streams } from './streams.ts';
import type { CompletionSpec, Surroundings } from './surroundings.ts';
import type { ProgramRun } from './run.ts';
import type { Environment } from './xdg.ts';

/** A refusal as the program reports it: its reason, detail and code. */
export interface RefusalReport {
	readonly message: string;
	readonly detail: readonly string[];
	readonly code: number;
	/**
	 * The spellings to suggest, each written to stderr as a `Try: ` line
	 * and listed under `try` in the default JSON document; none when
	 * absent.
	 */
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
	/** The name of the leaf that opens the builder; `i` by default. */
	readonly builder?: string;
	/**
	 * What globals alone open on a terminal, with no dry run, in place of
	 * the builder.
	 */
	readonly screen?: Screen<C, S>;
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
	 * @deprecated Build the program with `cli`, whose kit supplies the
	 * session; this member is removed before `0.2.0`.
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
	 * is routed: once each for `run`, a screen's `program.run` and the
	 * builder's assembled form, never for an argv cli-core derives. A
	 * completion request hands it the words between the shell and the
	 * word being completed, which stays as typed. `routed` is what
	 * routing read of that argv. A screen's and the builder's re-run hand
	 * it the globals as it rewrote them, so it must leave its own rewrite
	 * unchanged. A `Refusal` it throws ends the run as a refusal; any
	 * other throw exits 1.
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
	 * The config loader, over the spec's. `path` is what `--config`
	 * named, `undefined` without it.
	 */
	readonly load?: (path: string | undefined) => LoadedConfig<T>;
	/** The tree the run parses, over the spec's, as a test fixture sets. */
	readonly program?: Program<C>;
	/**
	 * The session each inner run of this call sets up with, over the
	 * program's, a kit's included: how a suite builds its own context.
	 */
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
export type BuilderRequest = {
	readonly builder: readonly string[];
};

type Globals = {
	readonly dryRun: boolean;
	readonly json: boolean;
	readonly yes: boolean;
	readonly config: string | undefined;
	readonly level: LogLevel;
};

/**
 * A program's tree as an Optique parser: the globals beside a leaf's
 * command or the builder's request.
 *
 * @public
 */
export type Program<C extends Context> = FluentParser<
	'async',
	Globals & (Command<C> | BuilderRequest),
	Record<string | symbol, unknown>
>;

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
	 * The tree a run of `argv` parses: each route its words name loaded,
	 * and, where the builder opens, by its leaf or by globals alone on a
	 * terminal, every command under the group it opens at. `onTerminal`
	 * is `false` by default.
	 */
	readonly tree: (
		argv: readonly string[],
		onTerminal?: boolean,
	) => Promise<Program<C>>;
	/**
	 * Parses `argv`, then prints, runs or describes what the leaf
	 * planned, and answers the exit code. Each call holds one state,
	 * disposed as it ends; a disposal that throws turns an exit of 0
	 * into 1.
	 */
	readonly run: (
		argv: readonly string[],
		opts?: RunProgramOptions<C, T, S>,
	) => Promise<number>;
	/** Reads an argv as the stand-ins do, before any route loads. */
	readonly reader: ArgvReader;
	/** The groups' names, as the builder's leaf completes them. */
	readonly groupNames: readonly string[];
}

/** A spec less the hooks a run is handed to: what its helpers read. */
export type Said<C extends Context> = Omit<
	ProgramSpec<C, unknown>,
	| 'refusal'
	| 'refusalJson'
	| 'session'
	| 'fallback'
	| 'words'
	| 'screen'
>;

/**
 * What a run asks of the commands its words name: to run one, its help,
 * its completions, the builder at it, or their description.
 */
export type Purpose =
	| 'run'
	| 'help'
	| 'complete'
	| 'builder'
	| 'describe';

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
	 * The words the command words land on, in order: every word but an
	 * option and a valued option's value, each `--` left out and the
	 * token after it kept as quoted. Past a `--` that ends the options, a
	 * later token starting with `-` lands in neither `landed` nor
	 * `options`, though the argv `words` is handed still holds it.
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

/** Where a word a fallback looks up stands in its run. */
export interface OperandSite {
	/**
	 * The landed word after it, if any: a word a `--` quotes without its
	 * `--`, and none for a trailing `--`.
	 */
	readonly next: string | undefined;
	/** Whether a `--` quotes `next`: false where there is no `next`. */
	readonly nextQuoted: boolean;
	/** What the run asks of its words: a description reaches no fallback. */
	readonly purpose: Exclude<Purpose, 'describe'>;
	readonly onTerminal: boolean;
	/** Whether a group's screen would open, as `Routed.screens` says. */
	readonly screens: boolean;
}

/**
 * The words after the group's name a hook answers for the looked-up
 * word. Under `consumesNext` they stand in place of the word and the
 * landed word after it, a `--` that quotes that word included.
 */
export interface Rewrite {
	readonly words: readonly string[];
	readonly consumesNext?: boolean;
}

/**
 * What a fallback's lookup answers: the words the word stands for,
 * none, or why it was not looked up.
 */
export type Looked<U> =
	| Rewrite
	| { readonly none: true }
	| { readonly unread: U };

/** What a fallback's note after a usage error explains. */
export type FallbackNote<U> =
	| {
			readonly kind: 'unread';
			readonly word: string;
			/** The lookup's reason, or the refusal the run's context threw. */
			readonly unread: U | { readonly refused: string };
			/** The argv that reads the word as the group's operand. */
			readonly longForm: readonly string[];
			readonly purpose: OperandSite['purpose'];
			/**
			 * Whether a group's screen would open, as `OperandSite.screens`
			 * says.
			 */
			readonly screens: boolean;
	  }
	| {
			readonly kind: 'option';
			readonly word: string;
			readonly longForm: readonly string[];
	  };

/**
 * A root word naming no root command, looked up as the operand of the
 * operand group `group` names. Each hook is handed the run it serves
 * last.
 */
export interface Fallback<
	C extends Context,
	U = unknown,
	S = undefined,
> {
	readonly group: string;
	/** A `Refusal` it throws ends the run as the long form's would. */
	lookup(
		word: string,
		ctx: C,
		site: OperandSite,
		run: ProgramRun<S>,
	): Awaitable<Looked<U>>;
	/**
	 * The line written to stderr after a usage error. The run holds the
	 * streams and the env an `io` of `Streams & { env }` reads.
	 */
	explain(note: FallbackNote<U>, run: ProgramRun<S>): string;
	/**
	 * The words a completion past `word` reads after the group's name.
	 * `next` is the landed word after `word`, as `OperandSite.next` is,
	 * and none where that word is the one being completed; `nextQuoted`
	 * says whether a `--` quotes it, as `OperandSite.nextQuoted` does.
	 * Answered with `consumesNext`, the words stand in place of `word`
	 * and `next` too, and with no `next` they complete nothing.
	 */
	readonly complete?: (
		word: string,
		around: Surroundings,
		run: ProgramRun<S>,
		next: string | undefined,
		nextQuoted: boolean,
	) => Awaitable<readonly string[] | Rewrite | undefined>;
}
