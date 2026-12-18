import type { Mode, Parser } from '@optique/core/parser';

import type { AnyParser } from '../../builder/fields.ts';
import { argvReader, valuedOptions } from '../argv.ts';
import type { ArgvReader } from '../argv.ts';
import { nameOf } from '../command.ts';
import type { Command, CommandParser, Context } from '../command.ts';
import type { Config, VariableDescription } from '../config.ts';
import type { ExitMeaning } from '../exit.ts';
import type {
	BuilderRequest,
	Program,
	ProgramSpec,
	Purpose,
} from '../spec.ts';
import type { builderOf } from './builder-leaf.ts';
import { isRoute } from './builders.ts';
import { completionStandIn } from './completion.ts';
import { routed } from './routes.ts';

/** The tree a run parses, and the top-level commands it holds. */
export interface Loaded<C extends Context> {
	readonly program: Program<C>;
	readonly commands: readonly CommandParser<C>[];
}

/** Loads the tree a run parses at `argv`. */
export type TreeLoader<C extends Context> = (
	argv: readonly string[],
) => Promise<Loaded<C>>;

export interface Whole {
	readonly name: string;
	readonly brief?: string;
	readonly description?: string;
	/** The names of the leaves cli-core added to the program's own. */
	readonly core: readonly string[];
	readonly exits: readonly ExitMeaning[];
	readonly variables: readonly VariableDescription[];
	/** The records the program was configured with, if any. */
	readonly records?: readonly string[];
	readonly program: AnyParser;
	readonly commands: readonly CommandParser<never>[];
	/** Whether the program declares a version, which `--version` prints. */
	readonly versioned?: boolean;
}

/** What a program's trees are built from, and the loads they share. */
export interface ProgramTree<C extends Context> {
	readonly spec: Pick<
		ProgramSpec<C, unknown, unknown>,
		| 'name'
		| 'brief'
		| 'description'
		| 'commands'
		| 'globals'
		| 'version'
	>;
	readonly records: readonly string[] | undefined;
	readonly config: Pick<Config<unknown>, 'variables'>;
	readonly exits: readonly ExitMeaning[];
	/** The leaf that opens the builder, where the program has one. */
	readonly builder: ReturnType<typeof builderOf>;
	/** The program over `held`, the root's own leaves among them. */
	readonly rooted: (
		held: readonly Parser<Mode, Command<C> | BuilderRequest, unknown>[],
	) => Program<C>;
	/** The program over `members`, the builder's leaf added. */
	readonly over: (members: readonly CommandParser<C>[]) => Program<C>;
	/**
	 * What `argv`'s words ask of the commands they name, and the words,
	 * read by `read`.
	 */
	readonly routing: (
		argv: readonly string[],
		onTerminal: boolean,
		read?: ArgvReader,
	) => { readonly purpose: Purpose; readonly words: readonly string[] };
	/** Refuses commands that write a record the program does not keep. */
	readonly kept: (commands: Whole['commands']) => void;
	/** What a load for a description answered, by the argv it was for. */
	readonly loadedFor: WeakMap<
		readonly string[],
		readonly CommandParser<C>[]
	>;
}

/** The tree for `argv`, each route it needs loaded. */
export async function load<C extends Context>(
	programTree: ProgramTree<C>,
	argv: readonly string[],
	onTerminal: boolean,
): Promise<Loaded<C>> {
	const { spec, over, routing, loadedFor } = programTree;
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

	const found = await walked(purpose, words);
	if (purpose !== 'help') return found;
	// A help flag an option the walk loaded takes as its value asks
	// for none: the run loads what a run of its words loads.
	const again = routing(
		argv,
		onTerminal,
		argvReader(valuedOptions(found.program.usage), spec.globals),
	);
	return again.purpose === 'help'
		? found
		: walked(again.purpose, again.words);
}

/** The whole tree over `loaded`, with the leaves cli-core adds. */
function wholeOf<C extends Context>(
	{
		spec,
		records,
		config,
		exits,
		builder,
		rooted,
		kept,
	}: ProgramTree<C>,
	loaded: readonly CommandParser<C>[],
): Whole {
	// Optique adds its completion command to a run, never to the tree.
	const held = [...loaded, ...builder, completionStandIn<C>()];
	const commands = held as unknown as Whole['commands'];
	kept(commands);
	return {
		name: spec.name,
		...(spec.brief === undefined ? {} : { brief: spec.brief }),
		...(spec.description === undefined
			? {}
			: { description: spec.description }),
		core: commands.slice(loaded.length).map(nameOf),
		exits,
		variables: config.variables ?? [],
		...(records ? { records } : {}),
		versioned: !!spec.version,
		program: rooted(held),
		commands,
	};
}

/**
 * The tree a description reads: every route under `words` loaded,
 * once, so what `load` answered for the same `argv` is read again.
 */
export async function whole<C extends Context>(
	programTree: ProgramTree<C>,
	words: readonly string[] = [],
	argv?: readonly string[],
): Promise<Whole> {
	return wholeOf(
		programTree,
		(argv ? programTree.loadedFor.get(argv) : undefined)
			?? (await routed(programTree.spec.commands, words, {
				purpose: 'describe',
				above: [],
			})),
	);
}

/**
 * The whole tree a search reads, and the top-level commands that did
 * not load, each left as its manifest tells it.
 */
export async function searched<C extends Context>(
	programTree: ProgramTree<C>,
): Promise<Whole & { readonly unloaded: string[] }> {
	const unloaded: string[] = [];
	const loaded = await Promise.all(
		programTree.spec.commands.map(async member => {
			const walk = (purpose: Purpose) =>
				routed([member], [], { purpose, above: [] });

			// One route that fails takes no other command's answer with it.
			return walk('describe').catch(() => {
				unloaded.push(isRoute(member) ? member.name : nameOf(member));
				return walk('help');
			});
		}),
	);
	return { ...wholeOf(programTree, loaded.flat()), unloaded };
}
