import { widthOf } from '../core/text.ts';
import { SEPARATOR } from './glyphs.ts';

/** A key and what it does. */
export type Hint = readonly [key: string, does: string];

/** The move keys, as every list screen names them. */
export const MOVE: Hint = ['↑↓ j k', 'move'];

export const QUIT: Hint = ['q', 'quits'];

/** Where a fitted hint line left some hints off. */
const CUT: Hint = ['…', ''];

/** The keys every checklist screen names first. */
export const CHECKLIST: readonly Hint[] = [
	MOVE,
	['space', 'toggles'],
	['a', 'all'],
];

/** The leaving key of a screen another screen opened: q goes back. */
export const back = (to: string): Hint => ['q', `back to ${to}`];

/** A screen's hint line as text: each key and what it does, apart. */
export const hintLine = (hints: readonly Hint[]): string =>
	hints.map(([key, does]) => `${key} ${does}`).join(SEPARATOR);

/** The columns a screen's hint line takes. */
export const hintWidth = (hints: readonly Hint[]): number =>
	widthOf([hintLine(hints)], line => line);

/**
 * The hint line of `all` that fits `columns`: those `optional` lacks,
 * then `optional`'s in its order while they fit, each in `all`'s order,
 * ending `…` where some were left off and the `…` fits.
 */
export function hintsFitting<T>(
	all: readonly T[],
	optional: readonly T[],
	hintOf: (item: T) => Hint,
	columns: number,
): Hint[] {
	const lineOf = (count: number): Hint[] => {
		const left = new Set(optional.slice(count));
		const line = all.filter(item => !left.has(item)).map(hintOf);
		return count < optional.length ? [...line, CUT] : line;
	};

	let count = 0;
	while (
		count < optional.length
		&& hintWidth(lineOf(count + 1)) <= columns
	)
		count += 1;
	const line = lineOf(count);
	return count < optional.length && hintWidth(line) > columns
		? line.slice(0, -1)
		: line;
}
