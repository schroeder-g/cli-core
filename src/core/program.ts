import type { LogLevel } from '@logtape/logtape';
import { or } from '@optique/core/constructs';
import type { Mode, Parser } from '@optique/core/parser';
import type { RunOptions } from '@optique/run';
import { isEqual } from 'es-toolkit/predicate';
import { openBuilder } from '../builder/index.ts';
import { form, place } from '../builder/fields.ts';
import { operandsAsked } from '../builder/operands.ts';
import { runPlan } from '../process/run.ts';
import { helpAcross, helpPastOperands } from './help/across.ts';
import {
	closedFor,
	exitsOf,
	helpPage,
	parsedBy,
	sharedOptions,
	usageLine,
} from './help/page.ts';
import { ended } from './help/report.ts';
import type { LineWriters, RefusalHooks } from './help/report.ts';
import { helped } from './help/search.ts';
import { usageRefusals } from './help/usage.ts';
import { reached } from './help/words.ts';
import { asksJson, flagsVersion } from './routing/json.ts';
import {
	completionOf,
	helpWords,
	opensBuilder,
	purposeOf,
} from './routing/purpose.ts';
import { aloneOf, namesGroup, screenOf } from './routing/screens.ts';
import { wordsRead } from './routing/words-read.ts';
import type {
	BuilderRequest,
	DefinedProgram,
	Program,
	ProgramSpec,
	RunProgramOptions,
	Said,
	Session,
	Purpose,
	FallbackNote,
} from './spec.ts';
import { BUILDER, builderOf } from './tree/builder-leaf.ts';
import { completionStandIn } from './tree/completion.ts';
import {
	globalsOf,
	globalsReader,
	withGlobals,
} from './tree/globals.ts';
import type { CoreViews, Present, Views } from '../ui/screen.ts';
import { presenter } from '../ui/views.ts';
import {
	argvReader,
	configFromArgv,
	HELP,
	levelFromArgv,
	valuedOptions,
} from './argv.ts';
import type { ArgvReader, Reading } from './argv.ts';
import {
	builders,
	isBuilt,
	isRoute,
	isTolerant,
	standIn,
} from './tree/builders.ts';
import {
	commandAt,
	isGroup,
	landing,
	membersOf,
	namesOf,
} from './tree/landing.ts';
import type { Landing } from './tree/landing.ts';
import { isAction, nameOf } from './command.ts';
import type {
	Awaitable,
	Command,
	CommandBuilders,
	CommandParser,
	Context,
	Invocation,
	RunningProgram,
	Screen,
	Tolerated,
} from './command.ts';
import type { Config, LoadedConfig } from './config.ts';
import { assertKept, declareWhole } from './help/describe.ts';
import { assertDistinct, declareEffects } from './effects.ts';
import type { Whole } from './help/describe.ts';
import { Failure, Refusal } from './errors.ts';
import { shellLine } from './plan.ts';
import { Exit, FAILED, REFUSED } from './exit.ts';
import { landedAt } from './landed.ts';
import { configureLogging } from './logging.ts';
import { lineReader } from './prompt.ts';
import { readOperands, scopedAt } from './tree/scopes.ts';
import { assertFallback, fallenBack } from './routing/fallback.ts';
import type { FallbackRun } from './routing/fallback.ts';
import { routedOf, unquotedOf } from './routing/routed.ts';
import { assertRoutes, routed } from './tree/routes.ts';
import type { Streams } from './streams.ts';
import {
	asksCompletion,
	COMPLETION_BUDGET,
	surroundedBy,
} from './surroundings.ts';
import { invocationOf, reading } from './resolve.ts';
import { disposeState, programRun } from './run.ts';
import type { ProgramRun, StateFactory } from './run.ts';
import { interactive, streamsContext } from './terminal.ts';
import { visibleText } from './text.ts';
import type { Loaded } from './tree/whole.ts';
import { writersOver } from './writers.ts';
import type { Environment } from './xdg.ts';

/** What the globals ask of a leaf's run, as its context carries it. */
type Asked = Pick<Context, 'dryRun' | 'json' | 'yes'>;

const VERSION_COMMAND = 'version';

const NOTHING_ASKED: Asked = { dryRun: false, json: false, yes: false };

// The first pass hands the context what it parsed, or a partial value
// when it stopped short; only `--config` is read from it.
const configPath = (parsed: unknown): string | undefined => {
	const path = (parsed as { config?: unknown } | null | undefined)
		?.config;
	return typeof path === 'string' ? path : undefined;
};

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
	/**
	 * The reader `routing` reads the argv with, before any route loads,
	 * and the options it knows take a value.
	 */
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

/** The streams `opts` injects, or the process's. */
const streamsOf = (opts: Partial<Streams>): Streams => ({
	stdin: opts.stdin ?? process.stdin,
	stdout: opts.stdout ?? process.stdout,
	stderr: opts.stderr ?? process.stderr,
});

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
			// oxlint-disable-next-line unicorn/no-useless-undefined -- no variables is a value here; `() => {}` would type it void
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

/** What a run the builder or a screen starts again carries over. */
interface Reentered<C extends Context> {
	readonly loaded?: Loaded<C>;
	readonly session: Session<C>;
	readonly root: () => string;
	/** Whether the run prints its completed line, which no one typed. */
	readonly completes?: boolean;
}

/**
 * What an attempt reads: the spec it starts and reports under, and the
 * run.
 */
interface Attempting<C extends Context, S> extends RefusalHooks<S> {
	readonly spec: Said<C> & RefusalHooks<S>['spec'];
}

/**
 * `attempt` over the writers of a run started over `argv`, logging at
 * the level its globals name and no completed line due, or the code
 * what it threw ends the run on, a refusal reported as `json` asks.
 */
async function attempted<C extends Context, S, V>(
	hooked: Attempting<C, S>,
	argv: readonly string[],
	json: boolean,
	attempt: (write: LineWriters) => Awaitable<V>,
): Promise<V | { readonly code: number }> {
	const { writers } = await starting(hooked.spec, argv, hooked.run);
	try {
		return await attempt(writers);
	} catch (error) {
		return { code: ended(error, { ...hooked, json, write: writers }) };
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
			? screenOf(loaded.commands, read, argv)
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
		return ended(error, { spec, run, json, write: writers });
	} finally {
		prompts.close();
	}
}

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

	assertKept(commands, records);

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

	const reading = { read: reader, valued: standing };

	const routes = { reader: reading, builderLeaf, spec };

	const routing = (
		argv: readonly string[],
		onTerminal: boolean,
		read = reader,
	) => purposeOf(routes, argv, onTerminal, read);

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
		reader: reading,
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

export type {
	DefinedProgram,
	ProgramSpec,
	RunProgramOptions,
	Session,
	SessionFactory,
	VersionReport,
} from './spec.ts';
