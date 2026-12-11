import { useInput } from 'ink';
import type { Key } from 'ink';

import { pressesOf } from '../presses.ts';
import { isInterrupt } from '../ScreenFrame.tsx';
import type { Help } from './useHelp.ts';
import { useLive } from './useLive.ts';

export interface ScreenKeys {
	/** q or Escape. */
	readonly onQuit: () => void;
	/**
	 * Every other key, after the cursor has taken ↑↓ and j k, with the
	 * row the cursor is on as the keys before it left it.
	 */
	readonly onKey?: (input: string, key: Key, at: number) => void;
	/** The screen's ? list, which answers its keys first. */
	readonly help?: Help;
}

export interface Screen {
	/** The row the cursor is on. */
	readonly index: number;
	/** Puts the cursor on a row, as a click does. */
	readonly select: (at: number) => void;
}

/**
 * What every list screen does with the keyboard: q or Escape quits, ↑↓
 * or j k move a cursor over `length` rows, and the rest reaches
 * `onKey`. The cursor stays within the rows as they come and go,
 * starting at `initial`. Each key of a run sent in one write acts in
 * turn, as if pressed alone.
 */
export function useScreen(
	length: number,
	{ onQuit, onKey, help }: ScreenKeys,
	initial = 0,
): Screen {
	const [index, current, setIndex] = useLive(initial);

	const within = (at: number): number =>
		Math.min(Math.max(0, at), Math.max(0, length - 1));

	useInput((input, key) => {
		if (isInterrupt(input, key)) return;
		for (const [one, alone] of pressesOf(input, key)) {
			if (help?.answer(one, alone)) continue;
			const at = within(current());
			if (alone.escape || one === 'q') return onQuit();
			if (alone.upArrow || one === 'k') setIndex(within(at - 1));
			else if (alone.downArrow || one === 'j') setIndex(within(at + 1));
			else onKey?.(one, alone, at);
		}
	});
	return {
		index: within(index),
		select: at => setIndex(within(at)),
	};
}
