import { useWindowSize } from 'ink';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { messageOf } from '../core/errors.ts';
import { padColumns, visibleText, widthOf } from '../core/text.ts';
import { Frame } from './Frame.tsx';
import { useKeyed } from './hooks/useKeyed.ts';
import { hintsWithin, STOP, WAIT } from './keys.ts';
import type { Binding } from './keys.ts';
import { PointedWindow } from './molecules/PointedWindow.tsx';
import { QueryLine } from './molecules/QueryLine.tsx';
import { moved, pointedIn } from './pointer.ts';
import type { Pointer } from './pointer.ts';

const KEEPS_NONE = 'the query keeps no row';

const COLUMN_GAP = '  ';

const START: Pointer = { key: undefined, at: 0 };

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

/** Each row's cells, and the header's, padded into aligned columns. */
function tableOf(
	header: readonly string[] | undefined,
	rows: readonly PickRow[],
	align: readonly ('left' | 'right')[],
): {
	readonly head: readonly string[];
	readonly lines: Map<string, string>;
} {
	const shown = (cells: readonly string[]) =>
		cells.map(cell => visibleText(cell));

	const body = rows.map(({ cells }) => shown(cells));
	const all = header === undefined ? body : [shown(header), ...body];
	const widths = Array.from(
		{ length: Math.max(0, ...all.map(cells => cells.length)) },
		(_, at) => widthOf(all, cells => cells[at] ?? ''),
	);

	const lineOf = (cells: readonly string[]): string =>
		cells
			.map((cell, at) => {
				const width = widths[at] ?? 0;
				if (align[at] === 'right')
					return ' '.repeat(width - Bun.stringWidth(cell)) + cell;
				return at === cells.length - 1 ? cell : padColumns(cell, width);
			})
			.join(COLUMN_GAP);

	return {
		head: header === undefined ? [] : [lineOf(shown(header))],
		lines: new Map(
			rows.map(({ word }, at) => [word, lineOf(body[at] ?? [])]),
		),
	};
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
	align = [],
	rows,
	keptBy: judged,
	initial = '',
	empty = KEEPS_NONE,
	onPick,
	onCancel,
}: PickViewProps): ReactNode {
	const { columns } = useWindowSize();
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

	const settle = (query: string, { words, notice }: Kept): void => {
		const fresh = {
			rows:
				words === null
					? lastGood.current.rows
					: rows.filter(({ word }) => words.has(word)),
			notice,
		};
		if (words !== null) lastGood.current = fresh;
		answers.set(query, fresh);
		setAnswered(count => count + 1);
	};

	const thrown = (error: unknown): Kept => ({
		words: null,
		notice: messageOf(error),
	});

	const ask = (query: string): void => {
		if (answers.has(query) || asking.has(query)) return;
		let answer: Kept | Promise<Kept>;
		try {
			answer = keptBy(query);
		} catch (error) {
			settle(query, thrown(error));
			return;
		}
		if (!(answer instanceof Promise)) {
			settle(query, answer);
			return;
		}
		asking.add(query);
		void answer.catch(thrown).then(kept => {
			asking.delete(query);
			settle(query, kept);
		});
	};

	const shownFor = (query: string): Shown =>
		answers.get(query) ?? lastGood.current;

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
			act: (place, press) => ({
				...place,
				pointer: moved(
					wordsOf(place.query),
					place.pointer,
					'key' in press && press.key === 'up' ? -1 : 1,
				),
			}),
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
	useEffect(() => ask(place.query));
	const { rows: kept, notice } = shownFor(place.query);
	const words = kept.map(({ word }) => word);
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
					lines={words.map(word => table.lines.get(word) ?? '')}
					at={pointedIn(words, place.pointer)}
					height={height}
					empty={empty}
				/>
			)}
		</Frame>
	);
}
