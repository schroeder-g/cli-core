const GRAPHEMES = new Intl.Segmenter(undefined, {
	granularity: 'grapheme',
});

const NOTHING: TextSlice = { before: '', at: '', after: '' };

/** One line of text and where its cursor is. */
export interface TextEdit {
	readonly value: string;
	/**
	 * The grapheme cluster the cursor is on, counted from 0; the count
	 * of them where it is past the last.
	 */
	readonly cursor: number;
}

/** The part of an edit a row shows: the cursor's cell and each side. */
export interface TextSlice {
	readonly before: string;
	/** The cluster under the cursor, a space past the last. */
	readonly at: string;
	readonly after: string;
}

const clustersOf = (value: string): string[] =>
	Array.from(GRAPHEMES.segment(value), ({ segment }) => segment);

const within = (cursor: number, count: number): number =>
	Math.min(Math.max(0, cursor), count);

/** An edit of `value`, its cursor past the last cluster. */
export const textEditOf = (value: string): TextEdit => ({
	value,
	cursor: clustersOf(value).length,
});

/**
 * `edit` with `text` put in at its cursor, the cursor after it. A code
 * point that joins the cluster before it, a combining mark or an emoji
 * modifier, adds no step.
 */
export function typed(edit: TextEdit, text: string): TextEdit {
	if (text === '') return edit;
	const clusters = clustersOf(edit.value);
	const cursor = within(edit.cursor, clusters.length);
	const before = clusters.slice(0, cursor).join('') + text;
	const value = before + clusters.slice(cursor).join('');
	return {
		value,
		cursor: within(clustersOf(before).length, clustersOf(value).length),
	};
}

/** `edit` without the cluster before its cursor; itself at the start. */
export function erased(edit: TextEdit): TextEdit {
	const clusters = clustersOf(edit.value);
	const cursor = within(edit.cursor, clusters.length);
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
	return to === edit.cursor ? edit : { value: edit.value, cursor: to };
}

/** `edit` with its cursor `steps` clusters on, back where negative. */
export const movedBy = (edit: TextEdit, steps: number): TextEdit =>
	movedTo(
		edit,
		within(edit.cursor, clustersOf(edit.value).length) + steps,
	);

/**
 * `edit` with each cluster drawn as the first cluster of `mask`, the
 * cursor on the cluster it was on.
 */
export function masked(edit: TextEdit, mask: string): TextEdit {
	const [char = ''] = clustersOf(mask);
	const count = clustersOf(edit.value).length;
	return {
		value: char.repeat(count),
		cursor: char === '' ? 0 : within(edit.cursor, count),
	};
}

/**
 * The `width` cells of `edit` around its cursor: the whole value where
 * it fits, else a window that keeps the cursor mid-row and stops at
 * either end of the value. A cursor past the last cluster takes a cell
 * of its own, and a wide cluster an edge cuts is drawn as a space.
 */
export function sliceWithin(edit: TextEdit, width: number): TextSlice {
	if (width <= 0) return NOTHING;
	const clusters = clustersOf(edit.value);
	const cursor = within(edit.cursor, clusters.length);
	const cells =
		cursor === clusters.length ? [...clusters, ' '] : clusters;
	const widths = cells.map(cell => Bun.stringWidth(cell));
	const starts = widths.map((_, index) =>
		widths.slice(0, index).reduce((sum, each) => sum + each, 0),
	);
	const total = widths.reduce((sum, each) => sum + each, 0);
	const left = within(
		(starts[cursor] ?? 0)
			- Math.floor(Math.max(0, width - (widths[cursor] ?? 1)) / 2),
		Math.max(0, total - width),
	);
	const drawn = cells.map((cell, index) => {
		const start = starts[index] ?? 0;
		const end = start + (widths[index] ?? 0);
		return start >= left && end <= left + width
			? cell
			: ' '.repeat(
					Math.max(
						0,
						Math.min(end, left + width) - Math.max(start, left),
					),
				);
	});
	return {
		before: drawn.slice(0, cursor).join(''),
		at: drawn[cursor] ?? '',
		after: drawn.slice(cursor + 1).join(''),
	};
}
