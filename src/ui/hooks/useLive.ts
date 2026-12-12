import { useRef, useState } from 'react';

/**
 * `useState` plus a reader of the last value set, ahead of a render, so
 * each key Ink hands a handler in one event acts on the one before it.
 */
export function useLive<T>(
	initial: T | (() => T),
): readonly [value: T, live: () => T, set: (next: T) => void] {
	const [value, setValue] = useState(initial);
	const latest = useRef(value);
	return [
		value,
		() => latest.current,
		next => {
			latest.current = next;
			setValue(() => next);
		},
	];
}
