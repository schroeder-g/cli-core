import { answeredWithin } from '../args/answered.ts';
import type { Awaitable } from '../core/command.ts';
import {
	COMPLETION_BUDGET,
	suggesting,
	surroundedBy,
} from '../core/surroundings.ts';
import type { Surroundings } from '../core/surroundings.ts';
import type { Environment } from '../core/xdg.ts';

export interface SurroundedOptions {
	/** The process's variables unless given. */
	readonly env?: Environment;
	/** The process's directory unless given. */
	readonly cwd?: string;
	/** Ms a suggester answers within; 130 unless given. */
	readonly budget?: number;
	/** When given, the start of the completion request `act` runs as. */
	readonly startedAt?: number;
}

/**
 * Runs `act` as a run's suggesters run, under `env` and `cwd`: as one
 * completion request begun at `startedAt` when it is given, else each
 * suggester's call with a budget of its own.
 */
export const surrounded = <T>(
	{
		env = process.env,
		cwd = process.cwd(),
		budget = COMPLETION_BUDGET,
		startedAt,
	}: SurroundedOptions,
	act: () => Promise<T>,
): Promise<T> =>
	surroundedBy(
		{
			env,
			cwd,
			budget,
			request: startedAt === undefined ? undefined : { startedAt },
		},
		act,
	);

/**
 * What `ask` answers as one suggester under `options`, as a TAB asks
 * it: in the surroundings `surrounded` gives, by their deadline; `none`
 * once the deadline passes or its signal aborts, or where `ask` throws.
 */
export const suggested = <T>(
	options: SurroundedOptions,
	ask: (around: Surroundings) => Awaitable<T>,
	none: T,
): Promise<T> =>
	surrounded(options, async () => {
		const { around, end } = suggesting();
		try {
			return await answeredWithin(around, () => ask(around), none);
		} finally {
			end();
		}
	});
