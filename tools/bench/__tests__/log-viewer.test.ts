import { describe, expect, test } from 'bun:test';

import {
	baselineOf,
	frameBytes,
	keyFrame,
	percentile,
	spreadOk,
	withinTarget,
} from '../log-viewer.ts';

const FRAME = '\u001b[?2026hab\u001b[?2026l';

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

describe('a frame cut short', () => {
	test('is not counted', () => {
		expect(frameBytes(`${FRAME}\u001b[?2026hab`)).toEqual([18]);
	});
});

describe('keyFrame', () => {
	test("answers the one frame's bytes", () => {
		expect(keyFrame(FRAME)).toBe(18);
	});

	test('refuses a key that drew none or two', () => {
		expect(() => keyFrame('')).toThrow('a key drew 0 frames');
		expect(() => keyFrame(FRAME + FRAME)).toThrow(
			'a key drew 2 frames',
		);
	});
});

describe('spreadOk', () => {
	test('takes medians under 20% apart, and no more', () => {
		expect(spreadOk([10, 11, 11.99])).toBe(true);
		expect(spreadOk([10, 11, 12])).toBe(false);
	});
});

describe('withinTarget', () => {
	const baseline = { bytes_per_frame: 100 };

	test('takes a p95 of 16 ms and the same bytes', () => {
		const now = { frame_ms_p95: 16, bytes_per_frame: 100 };

		expect(withinTarget(now, baseline)).toBe(true);
	});

	test('refuses a slower frame or one more byte', () => {
		const slow = { frame_ms_p95: 16.01, bytes_per_frame: 100 };
		const large = { frame_ms_p95: 16, bytes_per_frame: 101 };

		expect(withinTarget(slow, baseline)).toBe(false);
		expect(withinTarget(large, baseline)).toBe(false);
	});
});

describe('baselineOf', () => {
	const held = {
		bytes_per_frame: 100,
		columns: 200,
		rows: 120,
		lines: 10_000,
	};

	test('answers a baseline of this workload', () => {
		expect(baselineOf(JSON.stringify(held))).toMatchObject(held);
	});

	test('throws on text that holds no baseline', () => {
		expect(() => baselineOf('nope')).toThrow();
		expect(() => baselineOf('null')).toThrow('no bytes_per_frame');
		expect(() => baselineOf('{}')).toThrow('no bytes_per_frame');
	});

	test('throws on another workload', () => {
		const narrow = JSON.stringify({ ...held, columns: 80 });

		expect(() => baselineOf(narrow)).toThrow('its columns is 80');
	});
});
