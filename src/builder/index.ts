import type { CommandParser } from '../core/command.ts';
import { Refusal } from '../core/errors.ts';
import type { Streams } from '../core/streams.ts';
import { presentView } from '../ui/screen.ts';
import type { Exit } from '../ui/screen.ts';
import { place } from './fields.ts';
import type { AnyParser } from './fields.ts';
import { openedAt, operandsAsked } from './operands.ts';
import type { Opened } from './operands.ts';

export * from './fields.ts';

/**
 * Judges `path` from its one doc page: a word naming no command
 * refuses, and so does a path ending on a leaf, which has no levels to
 * pick.
 */
async function assertGroup(
	program: AnyParser,
	path: readonly string[],
): Promise<Opened> {
	if (path.length === 0) return { path, given: [] };
	const { path: resolved, levels } = await place(program, path);
	if (resolved.length < path.length)
		throw new Refusal(
			`\`${path.slice(0, resolved.length + 1).join(' ')}\` names no command group`,
		);
	if (levels.length === 0)
		throw new Refusal(
			`\`${path.join(' ')}\` is a command, not a group; run it with its options`,
		);
	return { path, given: [] };
}

/**
 * Opens the builder over `program` at the group `path`, on stderr, and
 * answers the argv it assembled, or `undefined` on cancel. Refuses a
 * path naming no group and a run `assertTerminal` refuses. Given the
 * program's `commands`, the path may hold operands, and each operand on
 * the way is a field in its slot, those typed filled in.
 */
export async function openBuilder(
	name: string,
	program: AnyParser,
	path: string[],
	io: Streams,
	commands?: readonly CommandParser<never>[],
): Promise<string[] | undefined> {
	const opened =
		commands === undefined
			? await assertGroup(program, path)
			: openedAt(commands, path);
	return presentView({
		io,
		refusal:
			'the builder needs a terminal; write the command and its options instead',
		view: () => import('./App.tsx').then(module => module.Builder),
		props: (exit: Exit<string[] | undefined>) => ({
			name,
			program,
			path: opened.path,
			given: opened.given,
			asked: (at: readonly string[]) =>
				commands === undefined
					? []
					: operandsAsked(commands, at, opened.given),
			onDone: argv => exit.done(argv),
			onError: error => exit.fail(error),
		}),
		onStderr: true,
	});
}
