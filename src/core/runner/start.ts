import type { LogLevel } from '@logtape/logtape';

import { ended } from '../help/report.ts';
import type { LineWriters, RefusalHooks } from '../help/report.ts';
import type { Reentered } from './running.ts';
import type { Said } from '../spec.ts';
import { levelFromArgv } from '../argv.ts';
import type { Awaitable, Context } from '../command.ts';
import { shellLine } from '../plan.ts';
import { configureLogging } from '../logging.ts';
import type { Streams } from '../streams.ts';
import { invocationOf } from '../resolve.ts';
import type { ProgramRun } from '../run.ts';
import { writersOver } from '../writers.ts';

/** The streams `opts` injects, or the process's. */
export const streamsOf = (opts: Partial<Streams>): Streams => ({
	stdin: opts.stdin ?? process.stdin,
	stdout: opts.stdout ?? process.stdout,
	stderr: opts.stderr ?? process.stderr,
});

/** The line `spec` writes before a run its resolvers completed. */
const completedLine = <C extends Context>(
	spec: Said<C>,
	words: readonly string[],
): string =>
	spec.completed?.(words) ?? `→ ${spec.name} ${shellLine(words)}`;

/**
 * A run's invocation of `argv`, and the line writers over its streams,
 * which write its completed line first when one is due.
 */
function announcing<C extends Context>(
	spec: Said<C>,
	argv: readonly string[],
	{
		stdout,
		stderr,
		env,
	}: Pick<ProgramRun, 'stdout' | 'stderr' | 'env'>,
	reentered: Reentered<C> | undefined,
) {
	const invocation = invocationOf(
		spec.name,
		argv,
		words => stderr.write(`${completedLine(spec, words)}\n`),
		reentered?.completes,
	);
	return {
		invocation,
		writers: writersOver({ stdout, stderr }, env, () =>
			invocation.flush(),
		),
	};
}

/**
 * The level a run logs at, the one cell its logging and its contexts
 * both read: logging starts at `start`, and `at` moves the cell,
 * reconfiguring logging only when the level changes.
 */
async function levelCell(
	start: LogLevel,
	write: (line: string) => void,
) {
	await configureLogging(start, write);
	let current = start;
	return {
		level: () => current,
		at: async (next: LogLevel) => {
			if (next === current) return;
			await configureLogging(next, write);
			current = next;
		},
	};
}

/**
 * A run's start: its invocation and writers, and its logging at the
 * level `argv`'s globals name, held in the cell answered as `logging`.
 */
export async function starting<C extends Context>(
	spec: Said<C>,
	argv: readonly string[],
	run: Pick<ProgramRun, 'stdout' | 'stderr' | 'env'>,
	reentered?: Reentered<C>,
	typed = argv,
) {
	const announced = announcing(spec, argv, run, reentered);
	return {
		...announced,
		logging: await levelCell(
			levelFromArgv(typed),
			announced.writers.err,
		),
	};
}

/** The run is over, with this code. */
export interface Ended {
	readonly ended: number;
}

/**
 * What an attempt reads: the spec it starts and reports under, and the
 * run.
 */
interface Attempting<C extends Context, S> extends RefusalHooks<S> {
	readonly spec: Said<C> & RefusalHooks<S>['spec'];
}

/**
 * `attempt` over the writers of a run started over `argv`, logging at
 * the level its globals name and no completed line due, or the code
 * what it threw ends the run on, a refusal reported as `json` asks.
 */
export async function attempted<C extends Context, S, V>(
	hooked: Attempting<C, S>,
	argv: readonly string[],
	json: boolean,
	attempt: (write: LineWriters) => Awaitable<V>,
): Promise<V | Ended> {
	const { writers } = await starting(hooked.spec, argv, hooked.run);
	try {
		return await attempt(writers);
	} catch (error) {
		return { ended: ended(error, { ...hooked, json, write: writers }) };
	}
}
