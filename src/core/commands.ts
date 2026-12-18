import type { CoreViews, Present, Views } from '../ui/screen.ts';
import { presenter } from '../ui/views.ts';
import { builders } from './tree/builders.ts';
import type { CommandBuilders, Context } from './command.ts';
import type { Config } from './config.ts';
import { assertDistinct } from './effects.ts';

export type NoViews = Readonly<Record<never, never>>;

/**
 * What a program registers beside its config: its own views, by name.
 * A name one of cli-core's views holds fails to type-check.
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
 * of cli-core's or the program's by name. `cli` defines a program, and
 * its kit holds these builders. `_T`, the config's type, is unread.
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
	 * The builders and `present` over `C`, such as the context an operand
	 * group's `over` gives its verbs. `O` names the records: a leaf of
	 * these declares no other and their groups take no command built over
	 * others, so one program's `over` calls name the same records. With
	 * no list given to `commands`, `O` is a type alone: nothing lists the
	 * records and no leaf is refused as it is built.
	 */
	over<C extends Context = Context, O extends R = R>(): Commands<
		C,
		T,
		V,
		O
	>;
}

/**
 * The command builders and `present` over the views a program
 * registers, once `over` names the context. `_config` is read for its
 * type alone.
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
	const held = records ? [...records] : undefined;
	if (held) assertDistinct(held);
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
