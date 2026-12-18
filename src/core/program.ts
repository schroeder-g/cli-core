import { or } from '@optique/core/constructs';
import type { Mode, Parser } from '@optique/core/parser';
import { exitsOf } from './help/page.ts';
import { purposeOf } from './routing/purpose.ts';
import { runWith } from './runner/run-in.ts';
import { streamsOf } from './runner/start.ts';
import type {
	BuilderRequest,
	DefinedProgram,
	Program,
	ProgramSpec,
	RunProgramOptions,
	Purpose,
} from './spec.ts';
import { BUILDER, builderOf } from './tree/builder-leaf.ts';
import { completionStandIn } from './tree/completion.ts';
import { withGlobals } from './tree/globals.ts';
import { argvReader, valuedOptions } from './argv.ts';
import { isRoute, standIn } from './tree/builders.ts';
import { isGroup } from './tree/landing.ts';
import { nameOf } from './command.ts';
import type { Command, CommandParser, Context } from './command.ts';
import type { Config } from './config.ts';
import { assertKept, declareWhole } from './help/describe.ts';
import { declareEffects } from './effects.ts';
import type { Whole } from './help/describe.ts';
import { FAILED } from './exit.ts';
import { assertFallback } from './routing/fallback.ts';
import { assertRoutes, routed } from './tree/routes.ts';
import { disposeState, programRun } from './run.ts';
import type { StateFactory } from './run.ts';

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

export type {
	DefinedProgram,
	ProgramSpec,
	RunProgramOptions,
	Session,
	SessionFactory,
	VersionReport,
} from './spec.ts';
