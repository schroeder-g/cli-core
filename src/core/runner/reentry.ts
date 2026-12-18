import type { RunOptions } from '@optique/run';

import { form } from '../../builder/fields.ts';
import { operandsAsked } from '../../builder/operands.ts';
import { helpPage, usageLine } from '../help/page.ts';
import type { Program } from '../spec.ts';
import { HELP } from '../argv.ts';
import { isBuilt } from '../tree/builders.ts';
import { commandAt, landing, membersOf } from '../tree/landing.ts';
import type { Context, RunningProgram } from '../command.ts';
import type { Loaded, TreeLoader } from '../tree/whole.ts';

/** The program a screen opened by one run reaches. */
export function runningOf<C extends Context>({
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
