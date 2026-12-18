import { asksJson } from '../routing/json.ts';
import { completionOf } from '../routing/purpose.ts';
import type { Running } from './running.ts';
import { attempted } from './start.ts';
import type { Ended } from './start.ts';
import type { FallbackNote } from '../spec.ts';
import type { Context } from '../command.ts';
import { fallenBack } from '../routing/fallback.ts';
import type { FallbackRun } from '../routing/fallback.ts';
import { routedOf } from '../routing/routed.ts';
import { interactive } from '../terminal.ts';

/** An argv as `words` rewrote it, or the end its rewrite came to. */
type Rewritten = { readonly argv: readonly string[] } | Ended;

/**
 * `argv` as the program's `words` rewrites it, or the code what it
 * threw ends the run on. A completion request's shell and the word it
 * completes are kept as typed.
 */
export async function rewritten<C extends Context, T, S>(
	running: Running<C, T, S>,
	argv: readonly string[],
): Promise<Rewritten> {
	const { spec, run } = running;
	const { words } = spec;
	if (words === undefined) return { argv };
	const json = asksJson(spec, argv, { at: 'typed' });
	// What the rewrite logs, or what it throws, goes where the run's does.
	return attempted(running, argv, json, () => {
		const onTerminal = interactive(run, 'screen');
		const { purpose } = running.routing(argv, onTerminal);
		const { commands, reader, builderLeaf } = running;

		// The view is over the argv `words` is handed.
		const handed = (given: readonly string[]) =>
			words(
				given,
				run,
				routedOf({
					argv: given,
					commands,
					reader,
					builderLeaf,
					purpose,
					onTerminal,
				}),
			);

		const completion = completionOf(argv);
		if (completion === undefined) return { argv: handed(argv) };
		return {
			argv: [
				...completion.shell,
				...handed(completion.words.slice(0, -1)),
				...completion.words.slice(-1),
			],
		};
	});
}

/**
 * Where the run's fallback takes `argv`: the argv it runs instead, or
 * none, a note for its refusal left in `notes`.
 */
export async function fellBack<C extends Context, T, S>(
	{ spec, builderLeaf, run }: Running<C, T, S>,
	argv: readonly string[],
	notes: FallbackNote<unknown>[],
	reading: Omit<FallbackRun<C, S>, 'globals' | 'builderLeaf' | 'run'>,
): Promise<string[] | undefined> {
	if (spec.fallback === undefined) return undefined;
	const fell = await fallenBack(
		spec.fallback,
		{ ...reading, globals: spec.globals, builderLeaf, run },
		argv,
	);
	if (fell !== undefined && 'note' in fell) notes.push(fell.note);
	return fell !== undefined && 'argv' in fell ? fell.argv : undefined;
}
