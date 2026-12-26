import type { KeyPress, KeyTable } from '../keys.ts';
import { useKeyed } from './useKeyed.ts';

/** Where a scroll box is over its rows. */
export interface Scroll {
	/** The first row shown. */
	readonly top: number;
	/**
	 * The pointed row, where the box points at one: the keys then move
	 * it, and the window keeps it in view. Left out, the box points at
	 * nothing; `-1` is not none here, and is read as row 0. Rows come
	 * and go under it, so read the row it is on from `windowOf`.
	 */
	readonly at?: number;
}

/** The rows a scroll box shows, as `windowOf` answers them. */
export interface ScrollWindow {
	/** The first row shown. */
	readonly top: number;
	/** How many rows are shown. */
	readonly size: number;
	/** Whether the box's last row is its count of the rows shown. */
	readonly counted: boolean;
	/**
	 * The pointed row, held within the rows; `undefined` where the
	 * scroll points at none or there are no rows.
	 */
	readonly at: number | undefined;
}

const within = (value: number, most: number): number =>
	Math.max(0, Math.min(value, most));

/** The top that keeps `row` in a window of `size` rows from `top`. */
const topFor = (top: number, row: number, size: number): number =>
	row < top ? row : row >= top + size ? row - size + 1 : top;

/** Whether a press goes towards the first row. */
const back = (press: KeyPress): boolean =>
	'key' in press
		? press.key === 'up' || press.key === 'pageup'
		: press.text === 'g';

/**
 * The rows a box `height` tall shows of `count`: all of them where they
 * fit, else one row fewer than its height, its last row being the
 * count, which a box under two rows tall has no room for. The first is
 * held within the rows and moved as far as the pointed row needs to be
 * in view, so a scroll left behind by a resize or by rows that came or
 * went is read where it now belongs.
 */
export function windowOf(
	scroll: Scroll,
	count: number,
	height: number,
): ScrollWindow {
	const rows = Math.max(0, Math.floor(height));
	const counted = count > rows && rows > 1;
	const size = Math.max(0, Math.min(count, counted ? rows - 1 : rows));
	const at =
		scroll.at === undefined || count < 1
			? undefined
			: within(scroll.at, count - 1);
	const held = within(Math.floor(scroll.top), count - size);
	return {
		top:
			at === undefined || size === 0
				? held
				: within(topFor(held, at, size), count - size),
		size,
		counted,
		at,
	};
}

/**
 * The scroll that keeps row `at` in view, the window moved only as far
 * as the row takes it; a scroll that points at a row points at `at`.
 * It answers `scroll` itself where nothing moves, and over no rows.
 */
export function scrolledTo(
	scroll: Scroll,
	at: number,
	count: number,
	height: number,
): Scroll {
	if (count < 1) return scroll;
	const row = within(at, count - 1);
	const { top } = windowOf({ top: scroll.top, at: row }, count, height);
	if (scroll.at === undefined)
		return top === scroll.top ? scroll : { top };
	return top === scroll.top && row === scroll.at
		? scroll
		: { top, at: row };
}

/** `scroll` moved `by` rows: its pointed row, or else its window. */
function stepped(
	scroll: Scroll,
	by: number,
	count: number,
	height: number,
): Scroll {
	const { top, size, at } = windowOf(scroll, count, height);
	if (at !== undefined)
		return scrolledTo(scroll, at + by, count, height);
	const next = within(top + by, count - size);
	return next === scroll.top ? scroll : { top: next };
}

/**
 * A scroll box's keys over `count` rows in `height`: ↑↓ a row, PgUp and
 * PgDn a page, g and G the first and the last row. They move the
 * pointed row where the scroll has one, else the window, never past
 * either end, and a key that moves nothing answers the scroll it was
 * handed. No key is listed where none can change the scroll.
 */
export const scrollKeys =
	(count: number, height: number): KeyTable<Scroll> =>
	scroll => {
		const { size, at } = windowOf(scroll, count, height);
		const pointed = scroll.at !== undefined;
		const still = pointed
			? count < 2 && at === scroll.at
			: count <= size;
		if (size === 0 || still) return [];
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

/**
 * A scroll box's place driven by its keys alone, for a caller with no
 * key table of its own; a screen that has one lifts `scrollKeys` onto
 * its state with `keysOver` instead.
 */
export const useScroll = (
	count: number,
	height: number,
	initial: Scroll = { top: 0 },
): readonly [scroll: Scroll, set: (next: Scroll) => void] =>
	useKeyed(initial, scrollKeys(count, height));
