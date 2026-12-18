import type { ProgramSpec, Session, Purpose } from '../spec.ts';
import type { Reading } from '../argv.ts';
import type { CommandParser, Context } from '../command.ts';
import type { Config } from '../config.ts';
import type { ProgramRun } from '../run.ts';
import type { GlobalsReading } from '../tree/globals.ts';
import type { Loaded, Whole } from '../tree/whole.ts';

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
	readonly reading: Reading;
	/** The globals the spec declares, read once. */
	readonly globals: GlobalsReading;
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
export type Running<C extends Context, T, S = undefined> = Compiled<
	C,
	T,
	S
> & {
	readonly run: ProgramRun<S>;
	/** Whether the run's streams can show a screen, read once. */
	readonly onTerminal: boolean;
};

/** What a run the builder or a screen starts again carries over. */
export interface Reentered<C extends Context> {
	readonly loaded?: Loaded<C>;
	readonly session: Session<C>;
	readonly root: () => string;
	/** Whether the run prints its completed line, which no one typed. */
	readonly completes?: boolean;
}

/** Runs `argv` again, from its rewrite, carrying `reentered` over. */
export type Rerun<C extends Context> = (
	argv: readonly string[],
	reentered: Reentered<C>,
) => Promise<number>;
