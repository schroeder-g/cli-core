import type { Key } from 'ink';

import { KEY_NAMES, listsKeys, STOP } from '../keys.ts';
import type { Binding, KeyName, KeyPress } from '../keys.ts';
import type { Help } from './useHelp.ts';
import { useKeyed } from './useKeyed.ts';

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

const FLAGS: Readonly<Record<KeyName, keyof Key>> = {
	up: 'upArrow',
	down: 'downArrow',
	left: 'leftArrow',
	right: 'rightArrow',
	enter: 'return',
	esc: 'escape',
	backspace: 'backspace',
	tab: 'tab',
	pageup: 'pageUp',
	pagedown: 'pageDown',
	home: 'home',
	end: 'end',
};

export interface ScreenKeys {
	/** q or Escape. */
	readonly onQuit: () => void;
	/**
	 * Every other key, after the cursor has taken ↑↓ and j k, with the
	 * row the cursor is on as the keys before it left it; STOP leaves
	 * the rest of the write unread.
	 */
	readonly onKey?: (
		input: string,
		key: Key,
		at: number,
	) => void | typeof STOP;
	/** The screen's ? list, which answers its keys first. */
	readonly help?: Help;
}

export interface Screen {
	/** The row the cursor is on. */
	readonly index: number;
	/** Puts the cursor on a row, as a click does. */
	readonly select: (at: number) => void;
}

/** A press as Ink hands a key pressed alone. */
const inkOf = (press: KeyPress): readonly [string, Key] =>
	'text' in press
		? [press.text, { ...PLAIN, shift: /^[A-Z]$/.test(press.text) }]
		: ['', { ...PLAIN, [FLAGS[press.key]]: true }];

/**
 * What every list screen does with the keyboard: q or Escape quits, ↑↓
 * or j k move a cursor over `length` rows from `initial`, held within
 * them as they come and go, and the rest reaches `onKey`, key by key.
 */
export function useScreen(
	length: number,
	{ onQuit, onKey, help }: ScreenKeys,
	initial = 0,
): Screen {
	const within = (at: number) =>
		Math.min(Math.max(0, at), Math.max(0, length - 1));

	const bindings: readonly Binding<number>[] = [
		...(help === undefined ? [] : [listsKeys<number>(help)]),
		{
			keys: ['esc', 'q'],
			does: 'quits',
			act: () => {
				onQuit();
				return STOP;
			},
		},
		{
			keys: ['up', 'k'],
			does: 'up',
			act: at => within(within(at) - 1),
		},
		{
			keys: ['down', 'j'],
			does: 'down',
			act: at => within(within(at) + 1),
		},
		{
			keys: [...KEY_NAMES, 'typed'],
			does: 'acts',
			act: (at, press) => {
				const [input, key] = inkOf(press);
				return onKey?.(input, key, within(at)) === STOP ? STOP : at;
			},
		},
	];
	const [index, setIndex] = useKeyed(initial, () => bindings, { help });
	return {
		index: within(index),
		select: at => setIndex(within(at)),
	};
}
