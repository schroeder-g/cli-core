import type { KeyPress, KeyTable } from '../keys.ts';

/** Where a scroll box is over its rows. */
export interface Scroll {
	/** The first row shown. */
	readonly top: number;
	/**
	 * The pointed row, where the box points at one: the keys then move
	 * it, and the window follows.
	 */
	readonly at?: number;
}

const within = (value: number, most: number): number =>
	Math.max(0, Math.min(value, most));

/** The rows shown at once: all that fit, else one fewer for the count. */
const sizeOf = (count: number, height: number): number =>
	count <= height
		? Math.max(0, count)
		: Math.max(0, height < 2 ? height : height - 1);

/** Whether a press goes towards the first row. */
const back = (press: KeyPress): boolean =>
	'key' in press
		? press.key === 'up' || press.key === 'pageup'
		: press.text === 'g';

/**
 * The rows a box `height` tall shows of `count`: its first, held within
 * the rows, and how many, a row being kept for the count line where
 * they do not all fit and the box is two rows or taller.
 */
export function windowOf(
	scroll: Scroll,
	count: number,
	height: number,
): { readonly top: number; readonly size: number } {
	const size = sizeOf(count, height);
	return { top: within(scroll.top, count - size), size };
}

/**
 * The scroll that keeps row `at` in view, the window moved only as far
 * as the row takes it; a scroll that points at a row points at `at`.
 * It answers `scroll` itself where nothing moves.
 */
export function scrolledTo(
	scroll: Scroll,
	at: number,
	count: number,
	height: number,
): Scroll {
	const { top, size } = windowOf(scroll, count, height);
	const row = within(at, count - 1);
	const next = within(
		row < top ? row : row >= top + size ? row - size + 1 : top,
		count - size,
	);
	if (scroll.at === undefined)
		return next === scroll.top ? scroll : { top: next };
	return next === scroll.top && row === scroll.at
		? scroll
		: { top: next, at: row };
}

/** `scroll` moved `by` rows: its pointed row, or else its window. */
function stepped(
	scroll: Scroll,
	by: number,
	count: number,
	height: number,
): Scroll {
	if (scroll.at !== undefined)
		return scrolledTo(
			scroll,
			within(scroll.at, count - 1) + by,
			count,
			height,
		);
	const { top, size } = windowOf(scroll, count, height);
	const next = within(top + by, count - size);
	return next === scroll.top ? scroll : { top: next };
}

/**
 * A scroll box's keys over `count` rows in `height`: ↑↓ a row, PgUp and
 * PgDn a page, g and G the first and the last row. They move the
 * pointed row where the scroll has one, else the window, never past
 * either end, and a key that moves nothing answers the scroll it was
 * handed. No key is listed where nothing can move.
 */
export const scrollKeys =
	(count: number, height: number): KeyTable<Scroll> =>
	scroll => {
		const size = sizeOf(count, height);
		const pointed = scroll.at !== undefined;
		if (size === 0 || (pointed ? count < 2 : count <= size)) return [];
		const does = pointed ? 'moves' : 'scrolls';
		return [
			{
				keys: ['up', 'down'],
				does,
				explains: `${does} a row`,
				act: (now, press) =>
					stepped(now, back(press) ? -1 : 1, count, height),
			},
			{
				keys: ['pageup', 'pagedown'],
				label: 'PgUp PgDn',
				does: 'pages',
				explains: `${does} a page`,
				shown: 'help',
				act: (now, press) =>
					stepped(now, back(press) ? -size : size, count, height),
			},
			{
				keys: ['g', 'G'],
				does: 'jumps',
				explains: 'jumps to the first or the last row',
				shown: 'help',
				act: (now, press) =>
					stepped(now, back(press) ? -count : count, count, height),
			},
		];
	};
