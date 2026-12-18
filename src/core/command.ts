import type { DocEntry } from '@optique/core/doc';
import { message, text } from '@optique/core/message';
import type { Message } from '@optique/core/message';
import { withDefault } from '@optique/core/modifiers';
import type { NonEmptyString } from '@optique/core/nonempty';
import type { Mode, Parser } from '@optique/core/parser';
import type { Usage, UsageTerm } from '@optique/core/usage';
import type { ValueParser } from '@optique/core/valueparser';

import { copyOf, overriding } from '../args/copy.ts';
import type { Effects, FlagOf, WriteMode, Writing } from './effects.ts';
import type { LogLevel } from './logging.ts';
import type { Plan } from './plan.ts';
import type { Settled } from './resolve.ts';
import type { ProgramRun } from './run.ts';
import { markedComputed, markedSecret, overEntries } from './marks.ts';
import type { Streams } from './streams.ts';
import type { Environment } from './xdg.ts';

// Type-only, never set: the records a command's leaves were built over,
// so a program over named records refuses a command built over others.
declare const RECORDS: unique symbol;

const COMPUTED_DEFAULT = 'computed';

/** What cli-core awaits: the value, or a promise of it. */
export type Awaitable<T> = T | Promise<T>;

/**
 * What every planner and action gets: the run's root, its streams and
 * its environment, injected or the process's, and whether it is a dry
 * run. A program extends it with what its own commands read.
 */
export interface Context extends Streams {
	/** What a step's relative `cwd` resolves against. */
	readonly root: string;
	/** The directory the root was located from. */
	readonly cwd: string;
	/** The variables the run reads, its config's among them. */
	readonly env: Environment;
	readonly dryRun: boolean;
	/**
	 * Whether the run asked for its result alone, as JSON; false unless
	 * the program declares `--json`.
	 */
	readonly json: boolean;
	/**
	 * Whether the run answers yes to every confirmation; false unless
	 * the program declares `--yes`.
	 */
	readonly yes: boolean;
	/**
	 * The level the run logs at when the context is built: `error` under
	 * `-q`, `info` by default, `debug` under `-v` and `trace` under `-vv`
	 * or more.
	 */
	readonly level: LogLevel;
	/**
	 * The absolute path of the config file the run names, whether or not
	 * it exists: `--config`'s, else the program's config variable's, else
	 * the default location. A relative path resolves against the
	 * process's directory, not `cwd`, as the load resolves it. Under a
	 * caller's `RunProgramOptions.load` it is the file the program's
	 * config would read, whatever that load read.
	 */
	readonly configFile: string;
	/** Writes one line to stdout, the stream the run was given. */
	readonly out: (line: string) => void;
	/** Writes one line to stderr, the stream the run was given. */
	readonly err: (line: string) => void;
	/**
	 * Whether each stream takes colour: a terminal, and `NO_COLOR` unset
	 * or empty.
	 */
	readonly colour: { readonly out: boolean; readonly err: boolean };
	/** The run's words as completed so far, a resolved word spliced in. */
	readonly invocation: Invocation;
	/** What a tolerant leaf's run went on past; none for any other run. */
	readonly tolerated?: Tolerated;
	/**
	 * Writes the completed line if it is due, then the question, to
	 * stderr and reads one line from stdin; rejects with a `Refusal` when
	 * the input ends before an answer.
	 */
	prompt(question: string): Promise<string>;
}

/** The run's words, from its first after the program's name. */
export interface Invocation {
	/** The program's name, as usage spells it. */
	readonly program: string;
	readonly words: readonly string[];
	/**
	 * Where in `words` the first word after the leaf's name stands,
	 * re-read on each access. Where the words reach no leaf, a group's
	 * screen say, it is the index after the last command name read, that
	 * group's, its typed operand's own index. It is the words' length
	 * before the run reads its tree, and where the words name no command.
	 * A spread copies the value it reads then.
	 */
	readonly leafAt: number;
	/**
	 * Each operand group's operand on the leaf's path, outermost first,
	 * re-read on each access; none before the run reads its tree. A
	 * spread copies the list it reads then.
	 */
	readonly operands: readonly InvokedOperand[];
	/**
	 * Inserts `words` at `at`, as they are given; `completes` makes the
	 * run's completed line due, unless it is already written. A word
	 * starting with `-` reads as an option unless a `--` goes in ahead of
	 * it: an operand's word picked as `-b` is spliced as `['--', '-b']`.
	 */
	splice(
		at: number,
		words: readonly string[],
		completes: boolean,
	): void;
	/**
	 * Writes the completed line to stderr if it is due, ahead of what the
	 * caller writes next; a second call, or one with nothing due, writes
	 * nothing. A command calls it before it writes to `stdout` or
	 * `stderr` itself, or spawns a child onto the run's streams, which no
	 * line writer sees.
	 */
	flush(): void;
}

/** An operand group's operand, as the invocation's words hold it. */
export interface InvokedOperand {
	/** The path to its group. */
	readonly group: readonly string[];
	/**
	 * The word typed or spliced, a quoting `--` left out; none when left
	 * out.
	 */
	readonly word: string | undefined;
	/**
	 * Where in `words` its word stands, past a quoting `--`, or where a
	 * word for it goes: after its group's name. A word spliced there that
	 * starts with `-` goes in behind a `--`, as `splice` says.
	 */
	readonly at: number;
}

/** What a resolver is asked for: the metavar it fills and the words. */
export interface Wanted {
	readonly metavar: string;
	readonly words: readonly string[];
}

/**
 * A word a resolver supplies; `completes` makes the completed line due,
 * as a pick does and an inference does not.
 */
export interface Resolution {
	readonly word: string;
	readonly completes: boolean;
}

/**
 * Supplies a word the user left out; `undefined` cancels the run, which
 * exits 0 and prints nothing.
 */
export type Resolver<C extends Context = Context> = (
	ctx: C,
	wanted: Wanted,
) => Promise<Resolution | undefined>;

/**
 * The refusals a tolerant leaf's run went on past, by their messages:
 * each is absent where nothing refused.
 */
export interface Tolerated {
	/** The root's: the run's root is its working directory. */
	readonly root?: string;
	/**
	 * The config file's: the run reads the variables over the defaults,
	 * or the defaults alone where the variables refused too.
	 */
	readonly config?: {
		readonly message: string;
		readonly readInstead: 'variables' | 'defaults';
	};
}

interface ActionBase<C extends Context> {
	run(ctx: C): Awaitable<number>;
}

/** An action that writes nothing, so `--dry-run` runs it as ever. */
interface Reading<C extends Context> extends ActionBase<C> {
	readonly readOnly: true;
	readonly dryRun?: 'describe' | 'self';
	describe?(root: string): string[];
}

/** An action that reads `ctx.dryRun` and answers its own preview. */
interface Previewing<C extends Context> extends ActionBase<C> {
	readonly dryRun: 'self';
	readonly readOnly?: boolean;
	describe?(root: string): string[];
}

/** An action whose `describe()` `--dry-run` prints in place of a run. */
interface Describing<C extends Context> extends ActionBase<C> {
	readonly readOnly?: boolean;
	readonly dryRun?: 'describe';
	describe(root: string): string[];
}

/**
 * A command that is no sequence of steps. `--dry-run` prints
 * `describe()` instead of running it, unless it is `readOnly` or its
 * `dryRun` is `'self'`, where it runs and needs no `describe`.
 */
export type Action<C extends Context = Context> =
	| Reading<C>
	| Previewing<C>
	| Describing<C>;

export type Planner<T, C extends Context = Context> = (
	value: T,
	ctx: C,
) => Awaitable<Plan<C> | Action<C>>;

/**
 * What a parsed leaf carries: its own planner, so dispatch needs no
 * switch.
 */
export interface Command<
	C extends Context = Context,
	R extends string = string,
> {
	readonly plan: (ctx: C) => Awaitable<Plan<C> | Action<C>>;
	readonly [RECORDS]?: R;
}

/** A leaf or a group: a parser whose value carries a planner. */
export type CommandParser<
	C extends Context = Context,
	R extends string = string,
> = Parser<Mode, Command<C, R>, unknown>;

export const isAction = <C extends Context>(
	result: Plan<C> | Action<C>,
): result is Action<C> => 'run' in result;

export const doc = (description: string): Message =>
	message`${text(description)}`;

/** `text` as a message, or none for none. */
export const prose = (text: string | undefined): Message | undefined =>
	text === undefined ? undefined : doc(text);

type AnyParser = Parser<Mode, unknown, unknown>;

const usageMarked = (usage: Usage): Usage =>
	usage.map((term): UsageTerm => {
		switch (term.type) {
			case 'optional':
			case 'multiple':
			case 'sequence':
				return { ...term, terms: usageMarked(term.terms) };
			case 'exclusive':
				return { ...term, terms: term.terms.map(usageMarked) };
			default:
				return markedSecret(term);
		}
	});

/** `parser`, each help entry of it changed by `change`. */
const withEntries = <P extends AnyParser>(
	parser: P,
	change: (entry: DocEntry) => DocEntry,
): P =>
	overriding<AnyParser>(parser, {
		getDocFragments: (...args) => {
			const found = parser.getDocFragments(...args);
			return Object.assign(copyOf(found), {
				fragments: found.fragments.map(fragment =>
					overEntries(fragment, change),
				),
			});
		},
	}) as P;

/**
 * `parser`, each option and argument of it a secret whatever its name:
 * help and a description withhold its default and its choices, the
 * builder hides what is typed for it, and a `Try:` line shows its value
 * as its metavar. A field left unmarked is a secret by its names alone.
 */
export const secret = <P extends AnyParser>(parser: P): P =>
	overriding<AnyParser>(
		withEntries(parser, entry => ({
			...entry,
			term: markedSecret(entry.term),
		})),
		{ usage: usageMarked(parser.usage) },
	) as P;

/**
 * `parser` with a default no help page and no description runs
 * `compute` to print: help shows `shown` in its place and a description
 * says `computed`. A run calls `compute` as Optique's `withDefault`
 * does, more than once and on a run it then refuses, so it is cheap,
 * repeatable and asks nothing. Optique's own `withDefault` also runs a
 * function default to print it.
 */
export const computed = <M extends Mode, V, S>(
	parser: Parser<M, V, S>,
	compute: () => V,
	shown = COMPUTED_DEFAULT,
) => {
	const says = doc(shown);
	return withEntries(
		withDefault(parser, compute, { message: says }),
		// The entries the default is of, and no other under `parser`.
		entry =>
			entry.default === says
				? { ...entry, term: markedComputed(entry.term) }
				: entry,
	);
};

/** A command parser's name: the first term of its usage. */
export const nameOf = (parser: CommandParser<never>): string => {
	const [term] = parser.usage;
	return term?.type === 'command' ? term.name : '';
};

/** An operand group's operand as help shows it. */
export interface OperandManifest {
	readonly metavar: NonEmptyString;
	readonly description?: string;
}

/**
 * A group as help and completion show it: its name, its description
 * and each command's, in order, and each group's under it. A
 * description closes on the not-built mark for a command not built.
 * `manifestAt` writes `built` and `leavesBuilt` beside it; where one is
 * given it is the state, and where absent the mark is.
 */
export interface GroupManifest {
	readonly name: string;
	readonly description: string;
	/** Whether any leaf under it is built. */
	readonly built?: boolean;
	readonly leaves: Readonly<Record<string, string>>;
	/** Whether each command of `leaves` is built, by the same names. */
	readonly leavesBuilt?: Readonly<Record<string, boolean>>;
	readonly aliases?: readonly string[];
	readonly operand?: OperandManifest;
	readonly groups?: Readonly<Record<string, GroupManifest>>;
}

/**
 * A command loaded only when the words name it, as help and completion
 * show it until then: by hand, or generated by `cli-core routes`.
 */
export interface Route<
	C extends Context = Context,
	R extends string = string,
> {
	readonly name: string;
	readonly description: string;
	/** Other words that name it, as a group's `aliases` do. */
	readonly aliases?: readonly string[];
	/**
	 * A leaf `notBuilt` plans, which help marks ` (not built)` before
	 * it loads; a group answers from its members.
	 */
	readonly unbuilt?: true;
	/**
	 * Loads the command alone; absent for a group, and for a member
	 * that loads with its group's `whole`.
	 */
	readonly load?: () => Awaitable<CommandParser<C, R>>;
	readonly group?: RouteGroup<C, R>;
}

/** What a route that is a group holds. */
export interface RouteGroup<
	C extends Context = Context,
	R extends string = string,
> {
	readonly operand?: OperandManifest;
	readonly footer?: string | readonly string[];
	/**
	 * Loads the group itself, for a run that stops at it: its screen,
	 * its usage, the builder.
	 */
	readonly whole: () => Awaitable<CommandParser<C, R>>;
	/**
	 * Loads an operand group's operand and `over` alone, which a run or a
	 * TAB past its name reads in place of `whole`.
	 */
	readonly scope?: () => Awaitable<OperandScope<C>>;
	/** Its commands, in help's order. */
	readonly members: readonly Route<C, R>[];
}

/** A group's command: built, or a route loaded when named. */
export type Member<
	C extends Context = Context,
	R extends string = string,
> = CommandParser<C, R> | Route<C, R>;

/**
 * A leaf as help shows it, `args` parsing what it takes into the value
 * its planner gets.
 */
export interface LeafSpec<
	M extends Mode,
	T,
	C extends Context = Context,
	R extends string = string,
> {
	readonly name: string;
	readonly description: string;
	/**
	 * Text closing this leaf's help page, above the program's footer; an
	 * array keeps its lines as they are laid out.
	 */
	readonly footer?: string | readonly string[];
	readonly args: Parser<M, T, unknown>;
	/** Gets what `args` parsed, each word left out resolved. */
	readonly plan: Planner<Settled<T>, C>;
	/**
	 * Runs past a root that cannot be found and a config file that
	 * fails, reading what it went on past as `ctx.tolerated`.
	 */
	readonly tolerant?: true;
	/**
	 * The records it reads and writes, printed above `footer`; `{}` says
	 * it touches none, which leaving it out does not. Its `flags` key
	 * writes by a flag of `args`.
	 */
	readonly effects?: Effects<R, NoInfer<FlagOf<T>>>;
}

/** A leaf that takes no arguments and no options of its own. */
export type BareLeafSpec<
	C extends Context = Context,
	R extends string = string,
> = Omit<
	LeafSpec<'sync', Readonly<Record<never, never>>, C, R>,
	'args'
>;

/** A leaf from its spec: a command whose value carries its planner. */
export interface LeafBuilder<
	C extends Context,
	R extends string = string,
> {
	<M extends Mode, T>(
		spec: LeafSpec<M, T, C, R>,
	): Parser<M, Command<C, R>, unknown>;
	(spec: BareLeafSpec<C, R>): Parser<'sync', Command<C, R>, unknown>;
}

/**
 * The program a screen was opened in, as the screen reaches it: each
 * path is a command's words, from the root.
 */
export interface RunningProgram {
	/** The words that opened this screen, the globals left out. */
	readonly at: readonly string[];
	/** `words` as this run would type them: its globals, then `words`. */
	argv(words: readonly string[]): readonly string[];
	/**
	 * Runs `argv` in this run's session and globals; answers its exit
	 * code.
	 */
	run(argv: readonly string[]): Promise<number>;
	/**
	 * Opens the builder at the group `path`, the root by default, and
	 * runs what it assembles as `run` does; 0 when it is cancelled.
	 */
	builder(path?: readonly string[]): Promise<number>;
	/** Whether the command at `path` is built, as `isBuilt` judges it. */
	builds(path: readonly string[]): Promise<boolean>;
	/**
	 * Whether the leaf at `path` takes a field it cannot run without,
	 * which the builder would ask for; false for a group or no command.
	 */
	asks(path: readonly string[]): Promise<boolean>;
	/** Writes the help page at `path`, the root's by default, to stderr. */
	help(path?: readonly string[]): Promise<void>;
	/**
	 * Writes the usage at `path`, the root's by default, to stderr: the
	 * paragraph its help page opens with.
	 */
	usage(path?: readonly string[]): Promise<void>;
}

/**
 * The state a screen's run is typed over: `S`, or `unknown` where the
 * screen names none.
 */
type ScreenState<S> = [S] extends [never] ? unknown : S;

/**
 * What a group that is a place, not a list, opens when named alone on a
 * terminal with no dry run or help, as the root does for globals alone:
 * a screen over the run's context, the program, and the outer run every
 * hook is handed, answering its exit code. A key handler the screen
 * sets up reads the run's state through `run` until the screen's answer
 * settles; the outer run then ends and disposes of the state, and a
 * later read gets the disposed value.
 *
 * `S` is the state the screen reads. A `Screen<C>` names none: its
 * `run.state` is `unknown`, and it assigns as the screen of a program
 * over any state. A program's screen is checked against the program's
 * context and state. A group's is checked against no state, its `run`
 * typed `ProgramRun<never>`: write it as the kit's `Types['Screen']`,
 * since a `run` annotated on an inline group screen is an assertion
 * nothing checks. `R`, the state the run is typed over, follows from
 * `S` and is written only for a group's slot,
 * `Screen<C, never, never>`. Two screens compare by `R`: compared by
 * `S`, a `Screen<C>` would be refused where a program names a state.
 */
export type Screen<
	C extends Context = Context,
	S = never,
	R = ScreenState<S>,
> = (
	ctx: C,
	program: RunningProgram,
	run: ProgramRun<R>,
) => Awaitable<number>;

/**
 * A group: its name, its description, the commands it holds, and the
 * screen it opens, if it is a place.
 */
export interface GroupSpec<
	C extends Context,
	R extends string = string,
> {
	readonly name: string;
	readonly description: string;
	/**
	 * Text closing this group's help page, above the program's footer; an
	 * array keeps its lines as they are laid out.
	 */
	readonly footer?: string | readonly string[];
	/**
	 * One command or more, in help's order; a route stands in until the
	 * words name it.
	 */
	readonly commands: readonly Member<C, R>[];
	readonly screen?: Screen<C, never, never>;
	/**
	 * Other words that name the group: each parses and runs as its name
	 * does, and neither completion nor help shows it.
	 */
	readonly aliases?: readonly string[];
}

/** The word an operand group reads between its name and its verbs. */
export interface OperandSpec<V, C extends Context = Context> {
	/** Its name in usage and help, `SPEC` say. */
	readonly metavar: NonEmptyString;
	/**
	 * Parses the word, sync or async: a dependency's source, say, from
	 * which a nested group's operand derives.
	 */
	readonly value: ValueParser<Mode, V>;
	/** The line beside the operand on help pages. */
	readonly description?: string;
	/**
	 * Verbs that run without it: the builder asks none of them for it,
	 * `asks` counts none, and none resolves it.
	 */
	readonly spareFor?: readonly string[];
	/**
	 * Supplies the word when it is left out, before a verb plans, spliced
	 * after the group's name.
	 */
	readonly resolve?: Resolver<C>;
	/**
	 * Spells the operand in a refusal's `Try:` lines where the run left
	 * it out; no run reads it and `resolve` is not called. `ctx` is a
	 * screen's, so `dryRun`, `json` and `yes` are false, scoped by the
	 * operands above; its `prompt` refuses and its `stdin` is empty. A
	 * `Refusal` answers none; any other error ends the run.
	 */
	readonly fill?: (ctx: C) => Awaitable<string | undefined>;
}

/** An operand as its group's verbs plan over it; neither when untyped. */
export interface Operand<V> {
	/** The word typed, a quoting `--` left out. */
	readonly word: string | undefined;
	/** What the operand's value parsed the word to. */
	readonly value: V | undefined;
}

/**
 * A group that reads an optional operand between its name and its
 * verbs, which plan and run over the context `over` gives.
 */
export interface OperandGroupSpec<
	C extends Context,
	V,
	D extends C,
	R extends string = string,
> extends Pick<
	GroupSpec<C>,
	'name' | 'description' | 'footer' | 'aliases'
> {
	readonly operand: OperandSpec<V, C>;
	/** One verb or more, in help's order, as a group's commands are. */
	readonly commands: readonly Member<D, R>[];
	/**
	 * The context the verbs and the screen get, over the run's and the
	 * operand.
	 */
	readonly over: (ctx: C, operand: Operand<V>) => D;
	/** What the group opens named alone, its operand or none after it. */
	readonly screen?: Screen<D, never, never>;
	/**
	 * The verb a run of its name and operand alone runs where no screen
	 * opens: off a terminal, or under a dry run.
	 */
	readonly alone?: string;
}

/**
 * An operand group's operand and the context it gives its verbs, apart
 * from them: what its route's `scope` loads.
 */
export interface OperandScope<
	C extends Context = Context,
	V = unknown,
> {
	readonly operand: OperandSpec<V, C>;
	// A method returning any context, so a scope over one value and one
	// context passes for a route's over any.
	over(ctx: C, operand: Operand<V>): Context;
}

/** The command builders over one program's context. */
export interface CommandBuilders<
	C extends Context,
	R extends string = string,
> {
	readonly leaf: LeafBuilder<C, R>;
	readonly group: (spec: GroupSpec<C, R>) => CommandParser<C, R>;
	/**
	 * A group whose operand comes before its verbs: a verb's name wins
	 * over the operand, and `--` quotes the one word after it.
	 */
	readonly operandGroup: <V, D extends C>(
		spec: OperandGroupSpec<C, V, D, R>,
	) => CommandParser<C, R>;
	/** The planner of a leaf whose task has not landed. */
	readonly notBuilt: Planner<unknown, C>;
	/**
	 * The group `manifest` names, built from its words alone: each leaf
	 * by its word and description, declaring that it touches no record
	 * and planned by `plan`, which refuses, `notBuilt` say; each nested
	 * group likewise. A leaf the manifest says is not built, by
	 * `leavesBuilt` or its description's mark, is planned by `notBuilt`
	 * whatever `plan` is. A manifest that names an operand is refused,
	 * and one that keys a group by other than its name. Nothing checks
	 * that `plan` refuses.
	 */
	readonly refusingGroup: (
		manifest: GroupManifest,
		plan: Planner<unknown, C>,
	) => CommandParser<C, R>;
	/** The builder of a leaf's writes of `mode`, one per record named. */
	readonly writing: (mode: WriteMode) => Writing<R>;
	/** A leaf's writes that replace each record named. */
	readonly replaces: Writing<R>;
	/** A leaf's writes that append to each record named. */
	readonly appends: Writing<R>;
	/** A leaf's writes that remove each record named. */
	readonly removes: Writing<R>;
}
