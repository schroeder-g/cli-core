import { describe, expect, test } from 'bun:test';

import type { Key } from 'ink';

import { pressesOf } from '../presses.ts';

/** A key event with no key named, as Ink reads plain text. */
const PLAIN: Key = {
	upArrow: false,
	downArrow: false,
	leftArrow: false,
	rightArrow: false,
	pageDown: false,
	pageUp: false,
	home: false,
	end: false,
	return: false,
	escape: false,
	ctrl: false,
	shift: false,
	tab: false,
	backspace: false,
	delete: false,
	meta: false,
	super: false,
	hyper: false,
	capsLock: false,
	numLock: false,
};

describe('pressesOf', () => {
	test('reads a run of plain text as a press per character', () => {
		expect(pressesOf('jq', PLAIN)).toEqual([
			['j', PLAIN],
			['q', PLAIN],
		]);
	});

	test('reads a carriage return in a run as Enter, a tab as Tab and a capital as shifted', () => {
		expect(pressesOf('a\rG\t', PLAIN)).toEqual([
			['a', PLAIN],
			['', { ...PLAIN, return: true }],
			['G', { ...PLAIN, shift: true }],
			['', { ...PLAIN, tab: true }],
		]);
	});

	test('leaves out the other control characters of a run', () => {
		expect(pressesOf('j\u0001\nk', PLAIN)).toEqual([
			['j', PLAIN],
			['k', PLAIN],
		]);
	});

	test('keeps a character outside the basic plane whole', () => {
		expect(pressesOf('é😀', PLAIN)).toEqual([
			['é', PLAIN],
			['😀', PLAIN],
		]);
	});

	test('answers a single key, a named key and a chord as they came', () => {
		const down = { ...PLAIN, downArrow: true };
		const meta = { ...PLAIN, meta: true };
		expect(pressesOf('q', PLAIN)).toEqual([['q', PLAIN]]);
		expect(pressesOf('', down)).toEqual([['', down]]);
		expect(pressesOf('jk', meta)).toEqual([['jk', meta]]);
	});

	test('keeps whole what is left of an escape sequence Ink did not name', () => {
		expect(pressesOf('[1;2q', PLAIN)).toEqual([['[1;2q', PLAIN]]);
		expect(pressesOf('OX', PLAIN)).toEqual([['OX', PLAIN]]);
	});
});
