import { or } from '@optique/core/constructs';
import type { Mode, Parser } from '@optique/core/parser';
import { exitsOf } from './help/page.ts';
import { purposeOf } from './routing/purpose.ts';
import { runWith } from './runner/entry.ts';
import { streamsOf } from './runner/start.ts';
import type {
	BuilderRequest,
	DefinedProgram,
	Program,
	ProgramSpec,
	RunProgramOptions,
} from './spec.ts';
import { BUILDER, builderOf } from './tree/builder-leaf.ts';
import { globalsReading, withGlobals } from './tree/globals.ts';
import { argvReader, valuedOptions } from './argv.ts';
import { isRoute, standIn } from './tree/builders.ts';
import { isGroup } from './tree/landing.ts';
import { nameOf } from './command.ts';
import type { Command, CommandParser, Context } from './command.ts';
import type { Config } from './config.ts';
import { assertKept, declareWhole } from './help/describe.ts';
import { declareEffects } from './effects.ts';
import { load, searched, whole } from './tree/whole.ts';
import type { Whole } from './tree/whole.ts';
import { FAILED } from './exit.ts';
import { assertFallback } from './routing/fallback.ts';
import { assertRoutes } from './tree/routes.ts';
import { disposeState, programRun } from './run.ts';
import type { StateFactory } from './run.ts';
import { interactive } from './terminal.ts';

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
		if (!first) throw new Error(`${spec.name} declares no command`);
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

	const programTree = {
		spec,
		records,
		config,
		exits: exitsOf(spec),
		builder,
		rooted,
		over,
		routing,
		kept: (held: Whole['commands']) => assertKept(held, records),
		loadedFor: new WeakMap<
			readonly string[],
			readonly CommandParser<C>[]
		>(),
	};

	const tree = async (argv: readonly string[], onTerminal = false) =>
		(await load(programTree, argv, onTerminal)).program;

	const compiled = {
		spec,
		config,
		commands,
		load: (argv: readonly string[], onTerminal: boolean) =>
			load(programTree, argv, onTerminal),
		routing,
		reader: reading,
		globals: globalsReading(spec.globals),
		builderLeaf,
		whole: (words?: readonly string[], argv?: readonly string[]) =>
			whole(programTree, words, argv),
		searched: () => searched(programTree),
	};

	// One run per call, which every inner run shares: its state is
	// disposed once the call's code is known, or as what it threw
	// passes.
	const run = async (
		argv: readonly string[],
		opts: RunProgramOptions<C, T, S> = {},
	): Promise<number> => {
		const streams = streamsOf(opts);
		const running = {
			...compiled,
			run: programRun(
				{
					...streams,
					env: opts.env ?? process.env,
					cwd: opts.cwd ?? process.cwd(),
				},
				state,
			),
			onTerminal: interactive(streams, 'screen'),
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
		...(records ? { records } : {}),
		build,
		tree,
		run,
		reader,
		groupNames,
	};
	declareWhole(defined, compiled.whole);
	return defined;
}
