import { useRef, useState } from 'react';

/**
 * A state as rendered, a reader of its newest value and its setter.
 * The reader answers what the last `set` left before React renders it,
 * so each key of a run acts on what the key before it left.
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
