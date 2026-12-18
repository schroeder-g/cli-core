import type { RunOptions } from '@optique/run';

import { form } from '../../builder/fields.ts';
import { openBuilder } from '../../builder/index.ts';
import { operandsAsked } from '../../builder/operands.ts';
import { helpPage, usageLine, closedFor } from '../help/page.ts';
import type { Program, Session } from '../spec.ts';
import { HELP } from '../argv.ts';
import { isBuilt } from '../tree/builders.ts';
import { commandAt, isLeaf, landing } from '../tree/landing.ts';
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

function runningOf<C extends Context>({
	options,
	closed,
	builderLeaf,
	writeErr,
	loadTree,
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
	readonly loadTree: TreeLoader<C>;
	readonly at: readonly string[];
	readonly globals: readonly string[];
	/** `argv` already carries the globals. */
	readonly again: (argv: readonly string[]) => Promise<number>;
	readonly build: (
		loaded: Loaded<C>,
		path: readonly string[],
	) => Promise<number>;
}): RunningProgram {
	const atPath = async (path: readonly string[]) => {
		const { program, commands } = await loadTree(path);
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
		const loaded = await loadTree(asked);
		return { ...loaded, program: closed(loaded.program, asked) };
	};

	const argv = (words: readonly string[]) => [...globals, ...words];

	return {
		at,
		argv,
		run: words => again(argv(words)),
		builder: async (path = []) =>
			build(await loadTree([builderLeaf, ...path]), path),
		builds: async path => {
			// Under the builder's leaf every route under the path loads.
			const { commands } = await loadTree([builderLeaf, ...path]);
			const found = commandAt(commands, path);
			return !!found && isBuilt(found);
		},
		asks: async path => {
			const { program, commands, names, found } = await atPath(path);
			if (!isLeaf(found)) return false;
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

/** The builder's and a screen's re-entries, both in this run's session. */
export function reentries<C extends Context, T, S>({
	running,
	rerun,
	argv,
	started: { invocation, writers },
	options,
	loadTree,
	made: { session, root, contextOf, lexical },
	typed,
}: {
	readonly running: Running<C, T, S>;
	readonly rerun: Rerun<C>;
	readonly argv: readonly string[];
	readonly started: {
		readonly invocation: Invocation;
		readonly writers: Pick<Context, 'err'>;
	};
	readonly options: RunOptions;
	readonly loadTree: TreeLoader<C>;
	readonly made: {
		readonly session: Session<C>;
		readonly root: () => string;
		readonly contextOf: (asked?: Asked) => C;
		readonly lexical: (argv: readonly string[]) => C;
	};
	readonly typed: () => readonly string[];
}) {
	const { spec, builderLeaf, run } = running;
	const { stdin, stdout, stderr } = run;

	const reenter = async (
		loaded: Loaded<C>,
		read: ArgvReader,
		path: readonly string[],
	) => {
		// A context the run cannot build refuses before the form opens.
		contextOf();
		invocation.flush();
		const assembled = await openBuilder(
			spec.name,
			loaded.program,
			[...path],
			{ stdin, stdout, stderr },
			loaded.commands,
		);
		if (!assembled) return 0;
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
				loadTree,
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
