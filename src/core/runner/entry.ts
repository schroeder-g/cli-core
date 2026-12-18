import { isEqual } from 'es-toolkit/predicate';

import { asksJson } from '../routing/json.ts';
import { completionOf } from '../routing/purpose.ts';
import type { Running, Reentered, Rerun } from './running.ts';
import { attempted } from './start.ts';
import type { Ended } from './start.ts';
import type { Context } from '../command.ts';
import { routedOf } from '../routing/routed.ts';
import { interactive } from '../terminal.ts';
import { versioned } from './version.ts';
import type { RunProgramOptions, FallbackNote } from '../spec.ts';
import { REFUSED } from '../exit.ts';
import {
	asksCompletion,
	COMPLETION_BUDGET,
	surroundedBy,
} from '../surroundings.ts';
import { runIn } from './run-in.ts';

/** An argv as `words` rewrote it, or the end its rewrite came to. */
type Rewritten = { readonly argv: readonly string[] } | Ended;

/**
 * `argv` as the program's `words` rewrites it, or the code what it
 * threw ends the run on. A completion request's shell and the word it
 * completes are kept as typed.
 */
async function rewritten<C extends Context, T, S>(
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
 * One run of the argv a caller handed in, as `words` rewrites it, its
 * suggesters in the run's surroundings; the builder's argv runs again
 * under the program and the session it was assembled in, over the tree
 * it loaded unless the rewrite changed the argv.
 */
export async function runWith<C extends Context, T, S>(
	running: Running<C, T, S>,
	given: readonly string[],
	opts: RunProgramOptions<C, T, S>,
	reentered?: Reentered<C>,
): Promise<number> {
	const rewrite = await rewritten(running, given);
	if ('ended' in rewrite) return rewrite.ended;
	const { argv } = rewrite;
	const carried =
		reentered === undefined || isEqual(argv, given)
			? reentered
			: { ...reentered, loaded: undefined };
	return surroundedBy(
		{
			env: running.run.env,
			cwd: running.run.cwd,
			budget: running.spec.completion?.budget ?? COMPLETION_BUDGET,
			request:
				carried === undefined && asksCompletion(argv)
					? {
							startedAt: opts.startedAt ?? Date.now(),
							warm: running.spec.completion?.warm,
						}
					: undefined,
		},
		() => noting(running, argv, opts, carried),
	);
}

/**
 * `--version`'s answer, else `runIn`, then the note its fallback
 * explains, on stderr after the refusal it ended on.
 */
async function noting<C extends Context, T, S>(
	running: Running<C, T, S>,
	argv: readonly string[],
	opts: RunProgramOptions<C, T, S>,
	reentered?: Reentered<C>,
): Promise<number> {
	const notes: FallbackNote<unknown>[] = [];

	const rerun: Rerun<C> = (next, carried) =>
		runWith(running, next, opts, carried);

	const code =
		(await versioned(running, argv))
		?? (await runIn({ running, opts, reentered, notes, rerun }, argv));
	const [note] = notes;
	const {
		spec: { fallback },
		run,
	} = running;
	if (code !== REFUSED || note === undefined || fallback === undefined)
		return code;
	run.stderr.write(`${fallback.explain(note, run)}\n`);
	return code;
}
