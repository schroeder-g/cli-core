/**
 * A cursor over keyed rows: `key` follows its row, `at` holds the place
 * once it is gone.
 */
export interface Pointer {
	readonly key: string | undefined;
	readonly at: number;
}

/** The row `pointer` is on among `keys`, -1 over none. */
export function pointedIn(
	keys: readonly string[],
	{ key, at }: Pointer,
): number {
	const found = key === undefined ? -1 : keys.indexOf(key);
	if (found !== -1) return found;
	return keys.length === 0 ? -1 : Math.min(at, keys.length - 1);
}

/** `pointer` moved `step` rows, held within `keys`. */
export function moved(
	keys: readonly string[],
	pointer: Pointer,
	step: number,
): Pointer {
	const now = pointedIn(keys, pointer);
	if (now === -1) return pointer;
	const at = Math.max(0, Math.min(keys.length - 1, now + step));
	return { key: keys[at], at };
}
