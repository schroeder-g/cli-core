const GRAPHEMES = new Intl.Segmenter(undefined, {
	granularity: 'grapheme',
});

const NOTHING: TextSlice = { before: '', at: '', after: '' };

/** What an edge of a slice shows where it cuts the value. */
const CUT = '…';

/** One line of text and where its cursor is. */
export interface TextEdit {
	readonly value: string;
	/**
	 * The grapheme cluster the cursor is on, counted from 0; the count
	 * of them where it is past the last.
	 */
	readonly cursor: number;
	/**
	 * The UTF-16 units of the cursor's cluster that lie before the point
	 * text goes in at, where text typed has joined the cluster after it
	 * and the rest of its run is still to come; absent at a cluster's
	 * start, which is where every step but `typed` leaves the cursor.
	 */
	readonly inside?: number;
}

/** The part of an edit a row shows: the cursor's cell and each side. */
export interface TextSlice {
	readonly before: string;
	/** The cluster under the cursor, a space past the last. */
	readonly at: string;
	readonly after: string;
}

/** The value segmented last, which a run of steps asks for again. */
let last: readonly [value: string, clusters: readonly string[]] = [
	'',
	[],
];

const segmented = (text: string): string[] =>
	Array.from(GRAPHEMES.segment(text), ({ segment }) => segment);

function clustersOf(value: string): readonly string[] {
	if (value !== last[0]) last = [value, segmented(value)];
	return last[1];
}

const within = (cursor: number, count: number): number =>
	Math.min(Math.max(0, cursor), count);

/** `edit`'s clusters and its cursor held within them. */
function placed(edit: TextEdit): {
	readonly clusters: readonly string[];
	readonly cursor: number;
} {
	const clusters = clustersOf(edit.value);
	return { clusters, cursor: within(edit.cursor, clusters.length) };
}

/** The UTF-16 units the first `count` of `clusters` take. */
function unitsOf(clusters: readonly string[], count: number): number {
	let units = 0;
	for (let index = 0; index < count; index += 1)
		units += clusters[index]?.length ?? 0;
	return units;
}

/** An edit of `value` whose text goes in at the offset `point`. */
function pointedAt(value: string, point: number): TextEdit {
	const clusters = clustersOf(value);
	let start = 0;
	for (let cursor = 0; cursor < clusters.length; cursor += 1) {
		if (start >= point) return { value, cursor };
		const end = start + (clusters[cursor]?.length ?? 0);
		if (end > point) return { value, cursor, inside: point - start };
		start = end;
	}
	return { value, cursor: clusters.length };
}

/**
 * An edit of `value`, its cursor past the last cluster. The value is
 * kept as given: a newline or a tab in it is drawn as a space and
 * submitted as it is.
 */
export const textEditOf = (value: string): TextEdit => ({
	value,
	cursor: clustersOf(value).length,
});

/**
 * `edit` with `text` put in at its cursor, the cursor after it. A code
 * point that joins the cluster before it, a combining mark or an emoji
 * modifier, adds no step; one that joins the cluster after it leaves
 * the cursor on that cluster with `inside` set, so a run typed a code
 * point at a time, as a paste is, stays together.
 */
export function typed(edit: TextEdit, text: string): TextEdit {
	if (text === '') return edit;
	const { clusters, cursor } = placed(edit);
	const inside = within(
		edit.inside ?? 0,
		clusters[cursor]?.length ?? 0,
	);
	// A cluster that ends before the point stays as it is, whatever
	// goes in after it, so only the value from the last one on is
	// segmented again: typing at the end of a long value segments its
	// tail, not the whole of it.
	const kept = inside > 0 ? cursor : Math.max(0, cursor - 1);
	const from = unitsOf(clusters, kept);
	const point = inside > 0 ? from + inside : unitsOf(clusters, cursor);
	const value =
		edit.value.slice(0, point) + text + edit.value.slice(point);
	last = [
		value,
		[...clusters.slice(0, kept), ...segmented(value.slice(from))],
	];
	return pointedAt(value, point + text.length);
}

/**
 * `edit` without the cluster before its cursor, or without what was
 * typed into the cursor's cluster where `inside` is set; itself at the
 * start.
 */
export function erased(edit: TextEdit): TextEdit {
	const { clusters, cursor } = placed(edit);
	const from = unitsOf(clusters, cursor);
	const inside = within(
		edit.inside ?? 0,
		clusters[cursor]?.length ?? 0,
	);
	if (inside > 0)
		return pointedAt(
			edit.value.slice(0, from) + edit.value.slice(from + inside),
			from,
		);
	if (cursor === 0) return edit;
	return {
		value: clusters.toSpliced(cursor - 1, 1).join(''),
		cursor: cursor - 1,
	};
}

/**
 * `edit` with its cursor on the cluster `cursor`, held within the
 * value, so `Infinity` is its end; itself where the cursor is there.
 */
export function movedTo(edit: TextEdit, cursor: number): TextEdit {
	const to = within(cursor, clustersOf(edit.value).length);
	return to === edit.cursor && edit.inside === undefined
		? edit
		: { value: edit.value, cursor: to };
}

/** `edit` with its cursor `steps` clusters on, back where negative. */
export const movedBy = (edit: TextEdit, steps: number): TextEdit =>
	movedTo(edit, placed(edit).cursor + steps);

/**
 * `edit` with each cluster drawn as the first cluster of `mask`, the
 * cursor on the cluster it was on.
 */
export function masked(edit: TextEdit, mask: string): TextEdit {
	const [char = ''] = clustersOf(mask);
	return {
		value: char.repeat(clustersOf(edit.value).length),
		cursor: edit.cursor,
	};
}

/** `cell` with `CUT` in its first cell, or in its last. */
const cut = (cell: string, end: 'first' | 'last'): string =>
	end === 'first'
		? CUT.padEnd(Bun.stringWidth(cell))
		: CUT.padStart(Bun.stringWidth(cell));

/**
 * At most `width` cells of `edit` around its cursor: the whole value
 * where it fits, else a window of `width` cells that keeps the cursor
 * mid-row and stops at either end of the value, `…` in the cell at
 * each edge that cuts the value, never the cursor's. A cursor past the
 * last cluster takes a cell of its own; a wide cluster an edge cuts,
 * and a cluster of no width, a newline or a tab among them, is drawn
 * as a space.
 */
export function sliceWithin(edit: TextEdit, width: number): TextSlice {
	if (!(width >= 1)) return NOTHING;
	const { clusters, cursor } = placed(edit);
	const cells = (
		cursor === clusters.length ? [...clusters, ' '] : clusters
	).map(cluster => (Bun.stringWidth(cluster) === 0 ? ' ' : cluster));
	const starts: number[] = [];
	let total = 0;
	for (const cell of cells) {
		starts.push(total);
		total += Bun.stringWidth(cell);
	}
	const ends = [...starts.slice(1), total];
	const left = within(
		(starts[cursor] ?? 0)
			- Math.floor(
				Math.max(
					0,
					width - ((ends[cursor] ?? 0) - (starts[cursor] ?? 0)),
				) / 2,
			),
		Math.max(0, total - Math.floor(width)),
	);
	const right = left + Math.floor(width);
	const drawn = cells.map((cell, index) => {
		const start = starts[index] ?? 0;
		const end = ends[index] ?? 0;
		return start >= left && end <= right
			? cell
			: ' '.repeat(
					Math.max(0, Math.min(end, right) - Math.max(start, left)),
				);
	});
	const first = drawn.findIndex(cell => cell !== '');
	const final = drawn.findLastIndex(cell => cell !== '');
	const marked = drawn.map((cell, index) => {
		if (index === cursor) return cell;
		if (index === first && left > 0) return cut(cell, 'first');
		return index === final && right < total ? cut(cell, 'last') : cell;
	});
	return {
		before: marked.slice(0, cursor).join(''),
		at: marked[cursor] ?? '',
		after: marked.slice(cursor + 1).join(''),
	};
}
