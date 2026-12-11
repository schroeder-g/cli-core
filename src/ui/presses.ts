import type { Key } from 'ink';

import { isControl } from '../core/text.ts';

/**
 * What is left of an escape sequence Ink names no key for, once it has
 * cut the escape off: a CSI or SS3 body and its final byte.
 */
const SEQUENCE_BODY = /^(?:\[[\x20-\x3f]*|O[\d;]*)[\x40-\x7e]$/;

/** One key as a handler reads it: Ink's `input` and `Key` for it. */
export type Press = readonly [input: string, key: Key];

/** A character of a run as Ink reads it pressed alone, if it is read. */
function pressOf(char: string, key: Key): Press[] {
	if (char === '\r') return [['', { ...key, return: true }]];
	if (char === '\t') return [['', { ...key, tab: true }]];
	if (isControl(char)) return [];
	return [[char, { ...key, shift: /^[A-Z]$/.test(char) }]];
}

/**
 * The keys one of Ink's input events holds, each as Ink reads it
 * pressed alone. Ink hands `useInput` a run of plain text, as a write
 * of several keys at once sends it, as one event: this reads each of
 * its characters as a press, a carriage return as Enter and a tab as
 * Tab, and leaves the other control characters out. A single key, a
 * named key, a chord with Ctrl or Meta and what is left of an escape
 * sequence Ink names no key for are one press, as they came. A screen
 * acts on each press against the state the press before it left.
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
