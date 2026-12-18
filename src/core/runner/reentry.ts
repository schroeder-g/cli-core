import type { RunOptions } from '@optique/run';

import { form } from '../../builder/fields.ts';
import { openBuilder } from '../../builder/index.ts';
import { operandsAsked } from '../../builder/operands.ts';
import { helpPage, usageLine, closedFor } from '../help/page.ts';
import type { Program, Session } from '../spec.ts';
import { HELP } from '../argv.ts';
import { isBuilt } from '../tree/builders.ts';
import { commandAt, landing, membersOf } from '../tree/landing.ts';
import type {
	Context,
	RunningProgram,
	CommandParser,
	Invocation,
	Screen,
} from '../command.ts';
import type { Loaded, TreeLoader } from '../tree/whole.ts';
import type { Asked } from './contexts.ts';
import type { Rerun, Running } from './running.ts';
import type { ArgvReader } from '../argv.ts';
import { scopedAt } from '../tree/scopes.ts';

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

/**
 * A run's two re-entries, both in this run's session: `reenter` opens
 * the builder over `loaded` at `path` and runs the argv the builder
 * assembles, and `opening` calls a screen with its context and the
 * program the screen reaches.
 */
export function reentries<C extends Context, T, S>({
	running,
	rerun,
	argv,
	started: { invocation, writers },
	options,
	tree,
	made: { session, root, contextOf, lexical },
	typed,
}: {
	readonly running: Running<C, T, S>;
	/** Runs an argv again, in this run's session. */
	readonly rerun: Rerun<C>;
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
		return rerun([...read.optionTokens(argv), ...assembled], {
			loaded,
			session,
			root,
		});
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
				again: next => rerun(next, { session, root, completes: true }),
				build: (loaded, path) => reenter(loaded, read, path),
			}),
			run,
		);
	};

	return { reenter, opening };
}
