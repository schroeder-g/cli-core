import { ALL_OPTION, HELP_FLAGS, JSON_OPTION } from '../argv.ts';
import { landing } from '../tree/landing.ts';
import type { Landing } from '../tree/landing.ts';
import type { CommandParser, Context } from '../command.ts';

export const HELP_ASIDES: readonly string[] = [
	JSON_OPTION,
	ALL_OPTION,
	...HELP_FLAGS,
];

// What `help` names is judged without parsing it, so the usage above an
// error is that of the command its words reach.
export const reached = <C extends Context>(
	commands: readonly CommandParser<C>[],
	asked: readonly string[] | undefined,
	placed: { readonly path: readonly string[] } | undefined,
	landed: Landing<C>,
) =>
	asked === undefined
		? (placed?.path ?? landed.path)
		: landing(commands, asked).path;
