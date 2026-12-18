import { describe, expect, test } from 'bun:test';

import type { Surroundings } from '../../core/surroundings.ts';
import {
	answeredWithin,
	LONGEST_OFFERED,
	MOST_OFFERED,
	offerable,
} from '../index.ts';

const NONE = 'none';

/** Surroundings whose deadline is `ms` away, aborted by `abort`. */
function within(
	ms: number,
): Surroundings & { readonly abort: () => void } {
	const controller = new AbortController();
	return {
		env: {},
		cwd: '/',
		deadline: Date.now() + ms,
		signal: controller.signal,
		shared: start => start(within(ms)),
		abort: () => controller.abort(),
	};
}

describe('answeredWithin', () => {
	test('answers what ask answers in time', async () => {
		expect(
			await answeredWithin(within(1000), () => 'asked', NONE),
		).toBe('asked');
	});

	test('answers none past the deadline, without asking', async () => {
		let asked = false;
		const answer = await answeredWithin(
			within(-1),
			() => {
				asked = true;
				return 'asked';
			},
			NONE,
		);
		expect(answer).toBe(NONE);
		expect(asked).toBe(false);
	});

	test('answers none once the signal aborts, or on a throw', async () => {
		const around = within(1000);
		const late = answeredWithin(
			around,
			() => new Promise(() => {}),
			NONE,
		);
		around.abort();
		expect(await late).toBe(NONE);
		expect(
			await answeredWithin(
				within(1000),
				() => {
					throw new Error('refused');
				},
				NONE,
			),
		).toBe(NONE);
	});
});

describe('offerable', () => {
	test('takes one printable word of at most LONGEST_OFFERED code points', () => {
		expect(offerable('alpha-1')).toBe(true);
		expect(offerable('é'.repeat(LONGEST_OFFERED))).toBe(true);
		expect(offerable('a'.repeat(LONGEST_OFFERED + 1))).toBe(false);
	});

	test('refuses an empty word, two words, and an unprintable character', () => {
		for (const word of [
			'',
			'two words',
			'tab\tword',
			'bell\u0007',
			`zero${String.fromCodePoint(0x20_0b)}width`,
		])
			expect(offerable(word)).toBe(false);
	});

	test('MOST_OFFERED is the count offering stops at', () => {
		expect(MOST_OFFERED).toBe(200);
	});
});
