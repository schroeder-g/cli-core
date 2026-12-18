import type { Place } from '../../builder/fields.ts';
import { scopeOf, screenAt } from '../tree/builders.ts';
import { isGroup, landing } from '../tree/landing.ts';
import type { CommandParser, Context, Screen } from '../command.ts';
import { landedAt } from '../landed.ts';
import { asksDryRun } from './routed.ts';
import type { ReadArgv } from './routed.ts';

/**
 * Whether `path` names a group and nothing more: as its help page
 * `placed` it, or, past an operand group, which no page places, as its
 * words land.
 */
export const namesGroup = <C extends Context>(
	commands: readonly CommandParser<C>[],
	placed: Place | undefined,
	path: readonly string[],
): boolean => {
	if (path.length === 0) return false;
	if (placed)
		return (
			placed.path.length === path.length && placed.levels.length > 0
		);
	const { command, read: consumed } = landing(commands, path);
	return consumed === path.length && !!command && isGroup(command);
};

/**
 * The screen of the group `argv`'s words name, at any depth and past
 * any operand; none on no words, a dry run, a help flag, or another
 * option or `--` beside the globals.
 */
export const screenOf = <C extends Context>({
	commands,
	reading: { read },
	landed: words,
	unquoted: plain,
}: ReadArgv<C>):
	| { readonly screen: Screen<C>; readonly words: readonly string[] }
	| undefined => {
	if (
		read.plainWords(plain).length === 0
		|| asksDryRun(read.optionTokens(plain))
		|| read.wantsHelp(plain)
	)
		return undefined;
	const screen = screenAt(commands, words);
	return screen ? { screen, words } : undefined;
};

/**
 * `argv` with its operand group's `alone` verb put after the typed
 * operand, where the words end on that operand; none otherwise.
 */
export function aloneOf<C extends Context>({
	argv,
	reading: { valued },
	landed: words,
	landing: { command, path, operands, read: consumed },
}: ReadArgv<C>): string[] | undefined {
	const at = landedAt(argv, valued);
	const alone = scopeOf(command)?.spec.alone;
	const typed = operands.at(-1);
	if (
		alone === undefined
		|| consumed !== words.length
		|| typed?.word === undefined
		|| typed.group.length !== path.length
	)
		return undefined;
	const after = (at.at(-1) ?? argv.length - 1) + 1;
	return [...argv.slice(0, after), alone, ...argv.slice(after)];
}
