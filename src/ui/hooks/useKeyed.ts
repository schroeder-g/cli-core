import { useInput } from 'ink';
import { useEffect, useRef } from 'react';

import { dispatchKeys, keyPressesOf } from '../keys.ts';
import type { Binding, KeyPress, KeyTable } from '../keys.ts';
import type { Help } from './useHelp.ts';
import { useLive } from './useLive.ts';

const closing = <S>(help: Help): Binding<S> => ({
	keys: ['?', 'q', 'esc'],
	does: 'closes the keys',
	shown: 'never',
	act: state => {
		help.toggle();
		return state;
	},
});

export interface KeyedOptions {
	/** The ? list, which takes ?, q and Escape first while it is open. */
	readonly help?: Help;
}

/**
 * A screen's state driven by its key table, each key of a burst acting
 * on what the one before it left. A WAIT holds the rest of the burst,
 * and the keys after it, until the next render; a STOP drops them.
 */
export function useKeyed<S>(
	initial: S,
	table: KeyTable<S>,
	{ help }: KeyedOptions = {},
): readonly [state: S, set: (next: S) => void] {
	const [state, current, set] = useLive(initial);
	const held = useRef<readonly KeyPress[]>([]);

	const act = (presses: readonly KeyPress[]): void => {
		const before = current();
		const done = dispatchKeys(
			now =>
				help?.isOpen() === true
					? [closing<S>(help), ...table(now)]
					: table(now),
			before,
			presses,
		);
		held.current = done.held;
		if (done.state !== before) set(done.state);
	};

	useEffect(() => {
		if (held.current.length > 0) act(held.current);
	});

	useInput((input, key) => {
		const presses = keyPressesOf(input, key);
		if (held.current.length > 0)
			held.current = [...held.current, ...presses];
		else act(presses);
	});

	return [state, set];
}
