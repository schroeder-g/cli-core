import type { Program } from '../spec.ts';
import type { CommandParser, Context } from '../command.ts';

/** The tree a run parses, and the top-level commands it holds. */
export interface Loaded<C extends Context> {
	readonly program: Program<C>;
	readonly commands: readonly CommandParser<C>[];
}

/** Loads the tree a run parses at `argv`. */
export type TreeLoader<C extends Context> = (
	argv: readonly string[],
) => Promise<Loaded<C>>;
