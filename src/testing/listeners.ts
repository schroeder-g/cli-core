import type { EventEmitter } from 'node:events';

import type { Awaitable } from '../core/command.ts';

type Listener = (...args: unknown[]) => void;

// Process's own overloads type its listeners by signal alone.
const events: EventEmitter = process;

const isSignal = (event: string | symbol): boolean =>
	typeof event === 'string' && event.startsWith('SIG');

const listening = (
	which: (event: string | symbol) => boolean,
): Map<string | symbol, Listener[]> =>
	new Map(
		events
			.eventNames()
			.filter(which)
			.map(event => [event, events.listeners(event) as Listener[]]),
	);

/**
 * Runs `run`, then takes off the process every listener it added for
 * an event `which` holds, a signal by default. Ink arms signal-exit for
 * the rest of the process, and signal-exit raises again a SIGINT no
 * other listener takes, so a later suite that emits one ends the whole
 * run with 130.
 */
export async function keepingListeners<T>(
	run: () => Awaitable<T>,
	which: (event: string | symbol) => boolean = isSignal,
): Promise<T> {
	const before = listening(which);
	try {
		return await run();
	} finally {
		for (const [event, listeners] of listening(which))
			for (const listener of listeners)
				if (!before.get(event)?.includes(listener))
					events.off(event, listener);
	}
}
