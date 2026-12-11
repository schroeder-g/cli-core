import type { Key } from 'ink';

import { useLive } from './useLive.ts';

export interface Help {
	/** Whether the list of every key shows in place of the hints. */
	readonly open: boolean;
	/**
	 * Takes a key the help answers: ? opens or closes it, and q or Escape
	 * close it before they reach the screen. True when it took the key.
	 * It reads what the key before it left, so `?` and `q` of one write,
	 * as `pressesOf` splits it, open the list and close it again.
	 */
	readonly answer: (input: string, key: Key) => boolean;
}

/** The ? list of every key a screen offers. */
export function useHelp(): Help {
	const [open, isOpen, setOpen] = useLive(false);
	return {
		open,
		answer: (input, key) => {
			if (input === '?') {
				setOpen(!isOpen());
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
