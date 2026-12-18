import type { Awaitable } from '../core/command.ts';
import { log } from '../core/logging.ts';
import type { Surroundings } from '../core/surroundings.ts';

/** The most words `offering` offers from one answer of its source. */
export const MOST_OFFERED = 200;

/**
 * The most code points in a word offered, and in a description before
 * `offering` cuts it.
 */
export const LONGEST_OFFERED = 200;

// One word a terminal draws, every character visible.
const OFFERABLE =
	/^[^\s\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]+$/u;

/** Whether `word` is one printable word of at most 200 code points. */
export const offerable = (word: string): boolean =>
	OFFERABLE.test(word) && Array.from(word).length <= LONGEST_OFFERED;

const reasonOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/**
 * What `ask` answers by `around`'s deadline, or `none` past it, once
 * its signal aborts, or on a throw, which is logged at debug.
 */
export async function answeredWithin<T>(
	around: Surroundings,
	ask: () => Awaitable<T>,
	none: T,
): Promise<T> {
	if (around.signal.aborted || Date.now() >= around.deadline)
		return none;

	let ended = () => {};

	const late = new Promise<T>(resolve => {
		ended = () => resolve(none);
		around.signal.addEventListener('abort', ended);
	});
	try {
		return await Promise.race([Promise.resolve().then(ask), late]);
	} catch (error) {
		log.debug('suggester failed: {reason}', {
			reason: reasonOf(error),
		});
		return none;
	} finally {
		around.signal.removeEventListener('abort', ended);
	}
}
