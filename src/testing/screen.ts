import type { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';

import type { DeclaredGlobals } from '../core/argv.ts';
import type { InputStream } from '../core/streams.ts';
import { keepingListeners } from './listeners.ts';
import { screen, terminal } from './streams.ts';
import type { TerminalOutput, TerminalSize } from './streams.ts';

const POLL_MS = 15;

const ENTER = '\r';

const DEFAULT_TIMEOUT_MS = 4000;

/** The screen's tail a failure shows. */
const TAIL = 800;

/** How long a failed drive gives the view to end on q before it throws. */
const QUIT_GRACE_MS = 2000;

/**
 * A key to send once the screen, its escapes stripped, satisfies
 * `until`; `before` is the screen as the step began.
 */
export interface Step {
	readonly label: string;
	readonly until: (now: string, before: string) => boolean;
	readonly key: string;
	/** Done once the screen satisfies the step, before the key. */
	readonly act?: () => void;
	/** A key to type, if any, while the step is unsatisfied. */
	readonly press?: (now: string, before: string) => string | undefined;
}

/** A view open on a fake terminal, its result pending. */
export interface Opened<T> {
	readonly input: InputStream & PassThrough;
	readonly out: TerminalOutput;
	readonly pending: Promise<T>;
}

export interface Driven<T> {
	readonly result: T;
	/** Every frame drawn, in order, the escapes stripped. */
	readonly screen: string;
	/** The frames as written, escapes included. */
	readonly raw: string;
}

export interface DriveOptions {
	readonly timeoutMs?: number;
	readonly pollMs?: number;
	/** What a failure appends: the calls a stub saw, for one. */
	readonly context?: () => string;
}

export const occurrences = (text: string, marker: string): number =>
	text.split(marker).length - 1;

/** Once `marker` is on the screen. */
export const shown = (marker: string, key: string): Step => ({
	label: `${marker} shown`,
	until: now => now.includes(marker),
	key,
});

/**
 * The builder's prompts for the globals, each left as it is, then its
 * `Run it?` answered yes: `--dry-run`, the `--json` and `--yes` the
 * program declares in its spec's `globals`, `--config FILE`, `-q,
 * --quiet` and `-v, --verbose`.
 */
export const globalSteps = ({
	json = false,
	yes = false,
}: DeclaredGlobals = {}): readonly Step[] => [
	shown('--dry-run', ENTER),
	...(json ? [shown('--json', ENTER)] : []),
	...(yes ? [shown('--yes', ENTER)] : []),
	shown('--config FILE', ENTER),
	shown('-q, --quiet', ENTER),
	shown('-v, --verbose', ENTER),
	shown('Run it?', 'y'),
];

/** Once `marker` has been drawn `times` over since the screen opened. */
export const drawn = (
	marker: string,
	key: string,
	times = 1,
): Step => ({
	label: `${marker} drawn ${times} times`,
	until: now => occurrences(now, marker) >= times,
	key,
});

/** Once `marker` has been drawn again since the step began. */
export const again = (marker: string, key: string): Step => ({
	label: `${marker} drawn again`,
	until: (now, before) =>
		occurrences(now, marker) > occurrences(before, marker),
	key,
});

/** Once the screen, as `frame` cuts it, matches `pattern`. */
export const matching = (
	pattern: RegExp,
	key: string,
	frame: (now: string) => string = now => now,
	act?: () => void,
): Step => ({
	label: `a frame matching ${pattern}`,
	until: now => pattern.test(frame(now)),
	key,
	act,
});

/**
 * Once `frame(screen)` matches `pattern`, typing `press` until then on
 * each new `place`, the frame by default; a null place, as between a
 * form's fields, and the step's first frame take none.
 */
export function seeking(
	pattern: RegExp,
	press: string,
	key: string,
	frame: (now: string) => string = now => now,
	place: (drawn: string) => string | null = drawn => drawn,
): Step {
	let last: string | null | undefined;
	return {
		label: `a frame matching ${pattern}, pressing ${JSON.stringify(press)}`,
		until: now => pattern.test(frame(now)),
		key,
		press: (now, before) => {
			last ??= place(frame(before));
			const at = place(frame(now));
			if (at === null || at === last) return undefined;
			last = at;
			return press;
		},
	};
}

/**
 * Opens a view through `start` on a fake terminal of `size` drawing to
 * `out`; once the view ends, the signal listeners Ink added are off the
 * process.
 */
export const open = <T>(
	start: (
		input: InputStream & PassThrough,
		out: TerminalOutput,
	) => Promise<T>,
	size?: Partial<TerminalSize>,
): Opened<T> => {
	const input = terminal();
	const out = screen(size);
	return {
		input,
		out,
		pending: keepingListeners(() => start(input, out)),
	};
};

/**
 * Sends each step's key once the screen satisfies it; a step the
 * screen never satisfies quits the view and fails with what it read.
 */
export async function drive<T>(
	{ input, out, pending }: Opened<T>,
	steps: readonly Step[],
	{
		timeoutMs = DEFAULT_TIMEOUT_MS,
		pollMs = POLL_MS,
		context = () => '',
	}: DriveOptions = {},
): Promise<Driven<T>> {
	for (const step of steps) {
		const before = stripVTControlCharacters(out.text());
		const deadline = Date.now() + timeoutMs;
		let now = before;
		while (!step.until(now, before)) {
			if (Date.now() > deadline) {
				input.write('q');
				await Promise.race([
					pending.catch(() => undefined),
					Bun.sleep(QUIT_GRACE_MS),
				]);
				throw new Error(
					`the screen never showed ${step.label}; it reads:\n${stripVTControlCharacters(out.text()).slice(-TAIL)}\n${context()}`,
				);
			}
			const typed = step.press?.(now, before);
			if (typed !== undefined) input.write(typed);
			await Bun.sleep(pollMs);
			now = stripVTControlCharacters(out.text());
		}
		step.act?.();
		// A frame is drawn at commit, and the input handlers it mounts
		// subscribe in effects React has queued behind it; a key sent
		// before they run reaches no handler.
		await new Promise(resolve => setImmediate(resolve));
		if (step.key !== '') input.write(step.key);
	}
	const result = await pending;
	return {
		result,
		screen: stripVTControlCharacters(out.text()),
		raw: out.text(),
	};
}
