import type { Place } from '../../builder/fields.ts';
import type { ArgvReader } from '../argv.ts';
import { scopeOf, screenAt } from '../tree/builders.ts';
import { landing, membersOf } from '../tree/landing.ts';
import type { CommandParser, Context, Screen } from '../command.ts';
import { landedAt } from '../landed.ts';
import { asksDryRun, unquotedOf } from './routed.ts';

/**
 * Whether `path`'s words name a group and nothing more: as its help
 * page `placed` them, or past an operand group, which no page places,
 * as they land.
 */
export const namesGroup = <C extends Context>(
	commands: readonly CommandParser<C>[],
	placed: Place | undefined,
	path: readonly string[],
): boolean => {
	if (path.length === 0) return false;
	if (placed !== undefined)
		return (
			placed.path.length === path.length && placed.levels.length > 0
		);
	const { command, read } = landing(commands, path);
	return (
		read === path.length
		&& command !== undefined
		&& membersOf(command) !== undefined
	);
};

/**
 * The screen `argv` opens, and the words that open it: that of the
 * group its words name alone, at any depth and past any operand, with
 * no dry run and no listing asked.
 */
export const screenOf = <C extends Context>(
	commands: readonly CommandParser<C>[],
	read: ArgvReader,
	argv: readonly string[],
):
	| { readonly screen: Screen<C>; readonly words: readonly string[] }
	| undefined => {
	const plain = unquotedOf(commands, read, argv);
	if (
		read.plainWords(plain).length === 0
		|| asksDryRun(read.optionTokens(plain))
		|| read.wantsHelp(plain)
	)
		return undefined;
	const words = read.landed(argv);
	const screen = screenAt(commands, words);
	return screen === undefined ? undefined : { screen, words };
};

/**
 * `argv` with the alone verb of the operand group its words name put
 * after the operand typed, which is all they hold past the group's
 * name; none for any other argv.
 */
export function aloneOf<C extends Context>(
	commands: readonly CommandParser<C>[],
	valued: ReadonlySet<string>,
	argv: readonly string[],
): string[] | undefined {
	const at = landedAt(argv, valued);
	const words = at.map(index => argv[index] ?? '');
	const { command, path, operands, read } = landing(commands, words);
	const alone = scopeOf(command)?.spec.alone;
	const typed = operands.at(-1);
	if (
		alone === undefined
		|| read !== words.length
		|| typed?.word === undefined
		|| typed.group.length !== path.length
	)
		return undefined;
	const after = (at.at(-1) ?? argv.length - 1) + 1;
	return [...argv.slice(0, after), alone, ...argv.slice(after)];
}
