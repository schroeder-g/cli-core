import type { Views } from '../../ui/screen.ts';
import { cli } from '../cli.ts';
import type { Context, Member } from '../command.ts';
import type { Config } from '../config.ts';
import { commands } from '../commands.ts';
import type { ProgramSpec } from '../program.ts';
import type { CommandsOptions, NoViews } from '../commands.ts';

/**
 * The builders over `C` and `present`, as `commands(config).over<C,
 * O>()` answers them, and `program`, which defines a program through
 * `cli` from a spec that carries its own session: a suite's programs
 * each set up their own context over the one config.
 */
export function programs<
	T,
	V extends Views = NoViews,
	const R extends string = string,
>(config: Config<T>, options: CommandsOptions<V, R> = {}) {
	const configured = commands<T, V, R>(config, options);
	return {
		over: <C extends Context = Context, O extends R = R>() => ({
			...configured.over<C, O>(),
			program: ({
				session,
				...spec
			}: Omit<ProgramSpec<C, T>, 'commands'> & {
				readonly commands: readonly Member<C, O>[];
			}) => cli({ config, ...options, session }).program(spec),
		}),
	};
}
