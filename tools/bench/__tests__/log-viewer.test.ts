import { describe, expect, test } from 'bun:test';

import { frameBytes, percentile } from '../log-viewer.ts';

describe('percentile', () => {
	test('answers the nearest rank', () => {
		expect(percentile([1, 2, 3, 4], 0.5)).toBe(2);
		expect(percentile([1, 2, 3, 4], 0.95)).toBe(4);
	});

	test('orders the values by number first', () => {
		expect(percentile([10, 9, 100], 0.5)).toBe(10);
	});

	test('throws on an empty list', () => {
		expect(() => percentile([], 0.5)).toThrow('no values');
	});
});

describe('frameBytes', () => {
	test('counts the bytes of each frame, markers included', () => {
		const raw =
			'\u001b[?25l\u001b[?2026hab\u001b[?2026l'
			+ '\u001b[?2026h↑↓\u001b[?2026l';

		expect(frameBytes(raw)).toEqual([18, 22]);
	});
});
