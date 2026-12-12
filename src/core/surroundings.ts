import { AsyncLocalStorage } from 'node:async_hooks';

import { COMPLETION } from './argv.ts';
import type { Environment } from './xdg.ts';

/** Ms a completion request answers within, unless its program says. */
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
	/**
	 * Ms since the epoch: the request's start plus its budget in a
	 * completion request, the suggester's call plus it in any other run.
	 */
	readonly deadline: number;
	/** Aborts at the deadline, and once the request or the call ends. */
	readonly signal: AbortSignal;
	/**
	 * What `start` answers, started at most once per completion request,
	 * however many suggesters ask, and once per call in any other run;
	 * it rejects at the deadline.
	 */
	shared<T>(start: (around: Surroundings) => Promise<T>): Promise<T>;
}

/** How a program's completion requests run. */
export interface CompletionSpec {
	/** Ms from the request's start by which it answers; 130 by default. */
	readonly budget?: number;
	/**
	 * Started as a completion request begins, before any lazy group
	 * loads; a suggester joins one through `around.shared`.
	 */
	readonly warm?: readonly ((
		around: Surroundings,
	) => Promise<unknown>)[];
}

/** Surroundings with their end, which aborts their signal. */
interface Bounded {
	readonly around: Surroundings;
	readonly end: () => void;
}

/** What one run sets beside its suggesters. */
interface Frame {
	readonly env: Environment;
	readonly cwd: string;
	readonly budget: number;
	/** A completion request's surroundings, which its suggesters share. */
	readonly request?: Surroundings;
}

/** What a run of a program's suggesters is surrounded by. */
interface RunSurroundings extends Omit<Frame, 'request'> {
	/** Set for a completion request: when it began, and what it warms. */
	readonly request?: {
		readonly startedAt: number;
		readonly warm?: CompletionSpec['warm'];
	};
}

const frames = new AsyncLocalStorage<Frame>();

const flagsAlone = new AsyncLocalStorage<true>();

/**
 * Whether `argv` asks a shell's completions, as Optique reads it: the
 * completion command first, a shell, then the words to complete.
 */
export const asksCompletion = (argv: readonly string[]): boolean =>
	argv[0] === COMPLETION && argv.length > 2;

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

/**
 * Surroundings over `env` and `cwd` with no deadline, ended by
 * `signal`.
 */
export function surroundingsUntil(
	frame: Pick<Frame, 'env' | 'cwd'>,
	signal: AbortSignal,
): Surroundings {
	const { around, end } = boundedBy(frame, Number.POSITIVE_INFINITY);
	if (signal.aborted) end();
	else signal.addEventListener('abort', end, { once: true });
	return around;
}

/**
 * Runs `act` with its suggesters in the run's surroundings: a
 * completion request's share one deadline, its warm work started first;
 * any other run's each count their budget from their call.
 */
export async function surroundedBy<T>(
	{ env, cwd, budget, request }: RunSurroundings,
	act: () => Promise<T>,
): Promise<T> {
	const asked =
		request === undefined
			? undefined
			: boundedBy({ env, cwd }, request.startedAt + budget);
	try {
		return await frames.run(
			{ env, cwd, budget, request: asked?.around },
			() => {
				for (const start of request?.warm ?? [])
					void asked?.around.shared(start);
				return act();
			},
		);
	} finally {
		asked?.end();
	}
}

const ownCall = ({ request, ...frame }: Frame, deadline: number) =>
	request === undefined
		? boundedBy(frame, deadline)
		: { around: request, end: () => {} };

/**
 * A suggester's surroundings: its completion request's, or its own,
 * ending at its budget from its call, or once the call ends.
 */
export const suggesting = (): Bounded => {
	const frame = frames.getStore() ?? outside();
	return ownCall(frame, Date.now() + frame.budget);
};

/** `ask`, in which the sources `offering` reads offer nothing. */
export const askingFlags = <T>(ask: () => T): T =>
	flagsAlone.run(true, ask);

/** Whether only flags are asked, as `askingFlags` asks them. */
export const askedFlags = (): boolean => flagsAlone.getStore() === true;

/** The completion request's deadline, while one is under way. */
export const requestDeadline = (): number | undefined =>
	frames.getStore()?.request?.deadline;

/**
 * A parse's surroundings: its completion request's, or its own with no
 * deadline, since a run waits on what it parses.
 */
export const parsing = (): Bounded =>
	ownCall(frames.getStore() ?? outside(), Number.POSITIVE_INFINITY);

/** The run under way, which keys what is read once per run. */
export const currentRun = (): object | undefined => frames.getStore();
