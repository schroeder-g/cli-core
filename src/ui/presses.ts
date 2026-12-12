import type { Key } from 'ink';

import { isControl } from '../core/text.ts';

/** A CSI or SS3 body Ink names no key for, its escape cut off. */
const SEQUENCE_BODY = /^(?:\[[\x20-\x3f]*|O[\d;]*)[\x40-\x7e]$/;

/** One key as a handler reads it: Ink's `input` and `Key` for it. */
export type Press = readonly [input: string, key: Key];

/** A character of a run as Ink reads it alone; none for a control. */
function pressOf(char: string, key: Key): Press[] {
	if (char === '\r') return [['', { ...key, return: true }]];
	if (char === '\t') return [['', { ...key, tab: true }]];
	if (isControl(char)) return [];
	return [[char, { ...key, shift: /^[A-Z]$/.test(char) }]];
}

/**
 * Ink hands `useInput` the keys of one write as one event: this splits
 * it into a press per character, `\r` as Enter and `\t` as Tab, other
 * controls dropped. A lone key, chord or escape body stays whole.
 */
export function pressesOf(input: string, key: Key): Press[] {
	const chars = Array.from(input);
	if (
		chars.length < 2
		|| key.ctrl
		|| key.meta
		|| SEQUENCE_BODY.test(input)
	)
		return [[input, key]];
	return chars.flatMap(char => pressOf(char, key));
}
