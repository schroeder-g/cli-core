import type { Key } from 'ink';

import { useLive } from './useLive.ts';

export interface Help {
	/** Whether the list of every key shows in place of the hints. */
	readonly open: boolean;
	/**
	 * Whether the list is open as the last key left it, ahead of a
	 * render.
	 */
	readonly isOpen: () => boolean;
	/** Opens the list, or closes it if open. */
	readonly toggle: () => void;
	/**
	 * Takes a key the help answers: ? toggles it, q or Escape close it.
	 * True when it took the key. It reads the newest state, so `?q` in
	 * one write opens the list and closes it.
	 */
	readonly answer: (input: string, key: Key) => boolean;
}

/** The ? list of every key a screen offers. */
export function useHelp(): Help {
	const [open, isOpen, setOpen] = useLive(false);

	const toggle = () => setOpen(!isOpen());

	return {
		open,
		isOpen,
		toggle,
		answer: (input, key) => {
			if (input === '?') {
				toggle();
				return true;
			}
			if (isOpen() && (key.escape || input === 'q')) {
				setOpen(false);
				return true;
			}
			return false;
		},
	};
}
