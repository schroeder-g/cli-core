import { describe, expect, test } from 'bun:test';

import {
	capture,
	screen,
	stdin,
	terminal,
} from '../../testing/index.ts';
import { interactive } from '../terminal.ts';

describe('interactive', () => {
	test('answers only when stdin, stdout and stderr are all terminals', () => {
		const on = {
			stdin: terminal(),
			stdout: screen(),
			stderr: screen(),
		};
		expect(interactive(on)).toBe(true);
		expect(interactive(on, 'screen')).toBe(true);
		for (const off of [
			{ ...on, stdin: stdin({ tty: false }) },
			{ ...on, stdout: capture() },
			{ ...on, stderr: capture() },
		]) {
			expect(interactive(off)).toBe(false);
			expect(interactive(off, 'screen')).toBe(false);
		}
	});

	test('draws a screen only on a stdin that takes raw mode', () => {
		const cooked = {
			stdin: stdin({ tty: true, raw: false }),
			stdout: screen(),
			stderr: screen(),
		};
		expect(interactive(cooked)).toBe(true);
		expect(interactive(cooked, 'screen')).toBe(false);
	});
});
