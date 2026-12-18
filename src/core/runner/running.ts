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
	/** Loads only the routes `argv` needs. */
	readonly load: (
		argv: readonly string[],
		onTerminal: boolean,
	) => Promise<Loaded<C>>;
	/** `argv`'s purpose, read before any route loads. */
	readonly routing: (
		argv: readonly string[],
		onTerminal: boolean,
	) => { readonly purpose: Purpose };
	/** What `routing` reads the argv with, before any route loads. */
	readonly reading: Reading;
	/** The globals the spec declares, read once. */
	readonly globals: GlobalsReading;
	readonly builderLeaf: string;
	/** Reuses what `load` loaded for the same `argv`. */
	readonly whole: (
		words?: readonly string[],
		argv?: readonly string[],
	) => Promise<Whole>;
	readonly searched: () => Promise<
		Whole & { readonly unloaded: string[] }
	>;
}

/**
 * The program and one outer run, handed to every hook and every inner
 * run it starts.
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
