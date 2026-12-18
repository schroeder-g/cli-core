import type { CoreViews, Present, Views } from '../ui/screen.ts';
import { presenter } from '../ui/views.ts';
import { builders } from './tree/builders.ts';
import type { CommandBuilders, Context } from './command.ts';
import type { Config } from './config.ts';
import { assertDistinct } from './effects.ts';

/** No views of a program's own: cli-core's alone. */
export type NoViews = Readonly<Record<never, never>>;

/**
 * What a program registers beside its config: its own views, by the
 * names it presents them by. A name cli-core's own views hold is not
 * the program's to take.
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
 * of cli-core's or of the program's by its name. A program is defined
 * by `cli`, whose kit holds these builders over its own context. The
 * second parameter, the config's type, is read by nothing here.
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
	 * The builders and `present` over the context `C`: an operand
	 * group's verbs, say, which plan over the context its `over` gives
	 * them. `O` names the records, those `commands` was given unless it
	 * names fewer: a leaf of these builders declares no other, and their
	 * groups take no command built over others, so each `over` of one
	 * program names the same records. Named here alone, with no list
	 * given to `commands`, the records are a type and no value: nothing
	 * lists them and no leaf is refused as it is built.
	 */
	over<C extends Context = Context, O extends R = R>(): Commands<
		C,
		T,
		V,
		O
	>;
}

/**
 * The command builders and `present` over `config` and the views a
 * program registers, once `over` names the context: the config's type
 * and the views' come from them.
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
	const held = records === undefined ? undefined : [...records];
	if (held !== undefined) assertDistinct(held);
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
