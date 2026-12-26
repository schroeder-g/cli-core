import { useWindowSize } from 'ink';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { messageOf } from '../core/errors.ts';
import { padColumns, visibleText, widthOf } from '../core/text.ts';
import { Frame } from './Frame.tsx';
import { useKeyed } from './hooks/useKeyed.ts';
import { hintsWithin, STOP, WAIT } from './keys.ts';
import type { Binding } from './keys.ts';
import { PointedWindow } from './molecules/PointedWindow.tsx';
import { QueryLine } from './molecules/QueryLine.tsx';
import { segmentsOf } from './paint.ts';
import type { Segment, Span } from './paint.ts';
import { moved, pointedIn } from './pointer.ts';
import type { Pointer } from './pointer.ts';
import { useTheme } from './theme.tsx';

const KEEPS_NONE = 'the query keeps no row';

const COLUMN_GAP = '  ';

const START: Pointer = { key: undefined, at: 0 };

/** Every column set left: one array, so a table drawn once stays. */
const LEFT: readonly ('left' | 'right')[] = [];

const ASCII = /^[ -~]*$/;

const CLUSTERS = new Intl.Segmenter(undefined, {
	granularity: 'grapheme',
});

/** One row a picker offers: the word it picks, and the cells it shows. */
export interface PickRow {
	readonly word: string;
	readonly cells: readonly string[];
}

/** The words a query keeps, null to keep the rows shown before. */
export interface Kept {
	readonly words: ReadonlySet<string> | null;
	/** What the screen says of the query, its error say. */
	readonly notice?: string;
	/**
	 * The kept words, best first: the rows are drawn in this order, a
	 * kept word it leaves out after those it names. Without it the rows
	 * keep their given order. It ranks and keeps nothing: a word it
	 * names that `words` does not hold is not drawn, and a word named
	 * twice stands at its first place. Ignored where `words` is null.
	 */
	readonly order?: readonly string[];
	/**
	 * By word, where the query matched its row's first cell, each
	 * character there drawn marked. An index counts UTF-16 units into
	 * that cell's text as drawn, which is `visibleText(cell)` and not
	 * the cell as given, so match that text: `fuzzyMatch(query,
	 * visibleText(cell)).at`. An index outside the cell marks nothing.
	 * Ignored where `words` is null, which keeps the marks shown
	 * before with the rows.
	 */
	readonly marks?: ReadonlyMap<string, readonly number[]>;
}

export interface PickViewProps {
	readonly title: string;
	readonly sub?: string;
	readonly header?: readonly string[];
	readonly align?: readonly ('left' | 'right')[];
	readonly rows: readonly PickRow[];
	/**
	 * The words `query` keeps; by default those whose word or a cell
	 * holds it, case aside.
	 */
	readonly keptBy?: (query: string) => Kept | Promise<Kept>;
	/** The query at first; none by default. */
	readonly initial?: string;
	/** What shows where the query keeps no row. */
	readonly empty?: string;
	readonly onPick: (word: string) => void;
	readonly onCancel: () => void;
}

interface Place {
	readonly query: string;
	readonly pointer: Pointer;
}

interface Shown {
	readonly rows: readonly PickRow[];
	readonly notice?: string;
	readonly marks?: Kept['marks'];
}

/** A row as drawn, and the span of it its first cell takes. */
interface Line {
	readonly text: string;
	readonly from: number;
	readonly to: number;
}

const containing =
	(rows: readonly PickRow[]) =>
	(query: string): Kept => {
		const sought = query.toLowerCase();
		return {
			words: new Set(
				rows
					.filter(({ word, cells }) =>
						[word, ...cells].some(text =>
							text.toLowerCase().includes(sought),
						),
					)
					.map(({ word }) => word),
			),
		};
	};

/**
 * `rows` with those `order` names first, in its order, then the rest
 * as given; as given where there is no order.
 */
function ordered(
	rows: readonly PickRow[],
	order: readonly string[] | undefined,
): readonly PickRow[] {
	if (order === undefined) return rows;
	const places = new Map(
		order.map((word, at) => [word, at] as const).toReversed(),
	);

	const placeOf = ({ word }: PickRow): number =>
		places.get(word) ?? order.length;

	return rows.toSorted((a, b) => placeOf(a) - placeOf(b));
}

/** Each row's cells, and the header's, padded into aligned columns. */
function tableOf(
	header: readonly string[] | undefined,
	rows: readonly PickRow[],
	align: readonly ('left' | 'right')[],
): {
	readonly head: readonly string[];
	readonly lines: Map<string, Line>;
} {
	const shown = (cells: readonly string[]) =>
		cells.map(cell => visibleText(cell));

	const body = rows.map(({ cells }) => shown(cells));
	const all = header === undefined ? body : [shown(header), ...body];
	const widths = Array.from(
		{ length: Math.max(0, ...all.map(cells => cells.length)) },
		(_, at) => widthOf(all, cells => cells[at] ?? ''),
	);

	/** The spaces before a cell: those that set it right, if any. */
	const indent = (cell: string, at: number): number =>
		align[at] === 'right'
			? (widths[at] ?? 0) - Bun.stringWidth(cell)
			: 0;

	const lineOf = (cells: readonly string[]): string =>
		cells
			.map((cell, at) => {
				const set = ' '.repeat(indent(cell, at)) + cell;
				return at === cells.length - 1
					? set
					: padColumns(set, widths[at] ?? 0);
			})
			.join(COLUMN_GAP);

	return {
		head: header === undefined ? [] : [lineOf(shown(header))],
		lines: new Map(
			rows.map(({ word }, at) => {
				const cells = body[at] ?? [];
				const first = cells[0] ?? '';
				const from = indent(first, 0);
				return [
					word,
					{ text: lineOf(cells), from, to: from + first.length },
				];
			}),
		),
	};
}

/**
 * Where each character of `text` starts and ends, a character being
 * what a reader takes for one: an emoji made of several is one.
 */
function clustersOf(text: string): (readonly [number, number])[] {
	if (ASCII.test(text))
		return Array.from(text, (_, at) => [at, at + 1] as const);
	return Array.from(CLUSTERS.segment(text), ({ index, segment }) => [
		index,
		index + segment.length,
	]);
}

/**
 * `line` with the characters of its first cell at `marks` underlined
 * in `color`; the line's text alone where nothing is marked.
 */
function marked(
	{ text, from, to }: Line,
	marks: readonly number[] | undefined,
	color: string,
): string | Segment[] {
	const starts = (marks ?? [])
		.map(at => from + at)
		.filter(at => at >= from && at < to);
	if (starts.length === 0) return text;
	const style = { color, underline: true };
	const spans: Span[] = [];
	for (const [start, end] of clustersOf(text)) {
		if (!starts.some(at => at >= start && at < end)) continue;
		const last = spans.at(-1);
		if (last?.end === start) spans[spans.length - 1] = { ...last, end };
		else spans.push({ start, end, style, rank: 0 });
	}
	return segmentsOf(text, spans);
}

/**
 * A screen to pick one row from: every printable key types into the
 * query, which narrows the rows; ↑↓ move, enter picks, esc cancels.
 * An enter before the query's rows are known waits for them.
 */
export function PickView({
	title,
	sub,
	header,
	align = LEFT,
	rows,
	keptBy: judged,
	initial = '',
	empty = KEEPS_NONE,
	onPick,
	onCancel,
}: PickViewProps): ReactNode {
	const { columns } = useWindowSize();
	const { accent } = useTheme();
	const keptBy = useMemo(
		() => judged ?? containing(rows),
		[judged, rows],
	);
	const answers = useMemo(
		() => new Map<string, Shown>(),
		[keptBy, rows],
	);
	const asking = useMemo(() => new Set<string>(), [keptBy, rows]);
	const lastGood = useRef<Shown>({ rows });
	const [, setAnswered] = useState(0);
	const table = useMemo(
		() => tableOf(header, rows, align),
		[header, rows, align],
	);

	// `drawn` is false for an answer that settles while the screen is
	// being drawn, which draws it without being told to draw again.
	const settle = (
		query: string,
		{ words, notice, order, marks }: Kept,
		drawn: boolean,
	): void => {
		const fresh =
			words === null
				? { ...lastGood.current, notice }
				: {
						rows: ordered(
							rows.filter(({ word }) => words.has(word)),
							order,
						),
						notice,
						marks,
					};
		if (words !== null) lastGood.current = fresh;
		answers.set(query, fresh);
		if (drawn) setAnswered(count => count + 1);
	};

	const thrown = (error: unknown): Kept => ({
		words: null,
		notice: messageOf(error),
	});

	const ask = (query: string, drawn = true): void => {
		if (answers.has(query) || asking.has(query)) return;
		let answer: Kept | Promise<Kept>;
		try {
			answer = keptBy(query);
		} catch (error) {
			settle(query, thrown(error), drawn);
			return;
		}
		if (!(answer instanceof Promise)) {
			settle(query, answer, drawn);
			return;
		}
		asking.add(query);
		void answer.catch(thrown).then(kept => {
			asking.delete(query);
			settle(query, kept, true);
		});
	};

	// A query still to be answered keeps the rows shown before, without
	// their marks, which were another query's.
	const shownFor = (query: string): Shown =>
		answers.get(query) ?? { ...lastGood.current, marks: undefined };

	const wordsOf = (query: string): string[] =>
		shownFor(query).rows.map(({ word }) => word);

	const keys = (): Binding<Place>[] => [
		{
			keys: ['typed'],
			does: 'filters',
			rank: 1,
			act: (place, press) =>
				'text' in press
					? { query: place.query + press.text, pointer: START }
					: place,
		},
		{
			keys: ['up', 'down'],
			does: 'move',
			act: (place, press) => {
				// A query typed in the same read has no answer yet, and
				// the pointer moves over its rows, not the last one's.
				ask(place.query);
				return {
					...place,
					pointer: moved(
						wordsOf(place.query),
						place.pointer,
						'key' in press && press.key === 'up' ? -1 : 1,
					),
				};
			},
		},
		{
			keys: ['enter'],
			does: 'picks',
			keep: true,
			act: place => {
				ask(place.query);
				const known = answers.get(place.query);
				if (known === undefined) return WAIT;
				const words = known.rows.map(({ word }) => word);
				const word = words[pointedIn(words, place.pointer)];
				if (word === undefined) return place;
				onPick(word);
				return STOP;
			},
		},
		{
			keys: ['esc'],
			does: 'cancels',
			keep: true,
			act: () => {
				onCancel();
				return STOP;
			},
		},
		{
			keys: ['backspace'],
			does: 'deletes',
			shown: 'never',
			act: place =>
				place.query === ''
					? place
					: {
							query: Array.from(place.query).slice(0, -1).join(''),
							pointer: START,
						},
		},
	];

	const [place] = useKeyed<Place>(
		{ query: initial, pointer: START },
		keys,
	);
	// Judged as the screen is drawn, so the frame that first shows a
	// query shows its rows where its judge answers at once.
	ask(place.query, false);
	const { rows: kept, notice, marks } = shownFor(place.query);
	const words = useMemo(() => kept.map(({ word }) => word), [kept]);
	const lines = useMemo(
		() =>
			words.map(word => {
				const line = table.lines.get(word);
				return line === undefined
					? ''
					: marked(line, marks?.get(word), accent);
			}),
		[words, marks, table, accent],
	);
	return (
		<Frame
			title={visibleText(title)}
			sub={sub === undefined ? undefined : visibleText(sub)}
			bar={<QueryLine query={visibleText(place.query)} />}
			notice={notice === undefined ? undefined : visibleText(notice)}
			hints={hintsWithin(keys(), columns)}
		>
			{height => (
				<PointedWindow
					head={table.head}
					lines={lines}
					at={pointedIn(words, place.pointer)}
					height={height}
					empty={empty}
				/>
			)}
		</Frame>
	);
}
