import { AsyncLocalStorage } from 'node:async_hooks';

import type { Environment } from './xdg.ts';

/** Ms a suggester answers within. */
export const COMPLETION_BUDGET = 130;

/**
 * Where a suggester runs: the run's variables and directory, and the
 * deadline it answers by.
 */
export interface Surroundings {
	/** The run's variables; the process's own outside any run. */
	readonly env: Environment;
	/** The run's working directory; the process's own outside any run. */
	readonly cwd: string;
	/** Ms since the epoch: the suggester's call plus its budget. */
	readonly deadline: number;
	/** Aborts at the deadline, and once the call ends. */
	readonly signal: AbortSignal;
	/**
	 * What `start` answers, started at most once per call however many
	 * times it is asked; it rejects at the deadline.
	 */
	shared<T>(start: (around: Surroundings) => Promise<T>): Promise<T>;
}

/** Surroundings with their end, which aborts their signal. */
interface Bounded {
	readonly around: Surroundings;
	readonly end: () => void;
}

/** What one run sets beside its suggesters. */
export interface Frame {
	readonly env: Environment;
	readonly cwd: string;
	readonly budget: number;
}

const frames = new AsyncLocalStorage<Frame>();

const outside = (): Frame => ({
	env: process.env,
	cwd: process.cwd(),
	budget: COMPLETION_BUDGET,
});

function boundedBy(
	{ env, cwd }: Pick<Frame, 'env' | 'cwd'>,
	deadline: number,
): Bounded {
	const ended = new AbortController();
	const timer = Number.isFinite(deadline)
		? setTimeout(
				() => ended.abort(new DOMException('deadline', 'TimeoutError')),
				Math.max(0, deadline - Date.now()),
			)
		: undefined;
	const late = new Promise<never>((_, reject) => {
		ended.signal.addEventListener('abort', () =>
			reject(ended.signal.reason),
		);
	});
	late.catch(() => {});
	const started = new Map<unknown, Promise<unknown>>();
	const around: Surroundings = {
		env,
		cwd,
		deadline,
		signal: ended.signal,
		shared: <T>(start: (around: Surroundings) => Promise<T>) => {
			let answer = started.get(start) as Promise<T> | undefined;
			if (answer === undefined) {
				answer = Promise.race([
					Promise.resolve().then(() => start(around)),
					late,
				]);
				answer.catch(() => {});
				started.set(start, answer);
			}
			return answer;
		},
	};
	return {
		around,
		end: () => {
			clearTimeout(timer);
			ended.abort();
		},
	};
}

/** Runs `act` with its suggesters in `frame`. */
export const surroundedBy = <T>(
	frame: Frame,
	act: () => Promise<T>,
): Promise<T> => frames.run(frame, act);

/**
 * A suggester's surroundings, ending at its budget from its call, or
 * once the call ends.
 */
export const suggesting = (): Bounded => {
	const frame = frames.getStore() ?? outside();
	return boundedBy(frame, Date.now() + frame.budget);
};
