import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { renderToString, Text } from 'ink';
import { memo, useState } from 'react';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import type { Driven, Step } from '../../testing/index.ts';
import { useKeyed } from '../hooks/useKeyed.ts';
import {
	scrolledTo,
	scrollKeys,
	useScroll,
	windowOf,
} from '../hooks/useScroll.ts';
import type { Scroll } from '../hooks/useScroll.ts';
import { dispatchKeys, helpOf, hintsOf, STOP } from '../keys.ts';
import type { Binding, KeyPress } from '../keys.ts';
import { ScrollBox } from '../molecules/ScrollBox.tsx';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

const DOWN_KEY = '\u001b[B';

const UP: KeyPress = { key: 'up' };

const DOWN: KeyPress = { key: 'down' };

const PAGE_UP: KeyPress = { key: 'pageup' };

const PAGE_DOWN: KeyPress = { key: 'pagedown' };

const FIRST: KeyPress = { text: 'g' };

const LAST: KeyPress = { text: 'G' };

/** The rows of the box every drawn test scrolls. */
const COUNT = 30;

const HEIGHT = 10;

const MANY = 10_000;

const TOP: Scroll = { top: 0 };

/** How often each counted row has rendered, by its index. */
const renders = new Map<number, number>();

const keyOf = (index: number): string => `key ${index}`;

const rowOf = (index: number): ReactNode => (
	<Text wrap='truncate-end'>{`row ${index}`}</Text>
);

const linesOf = (drawn: ReactNode, columns = 40): string[] =>
	stripVTControlCharacters(renderToString(drawn, { columns })).split(
		'\n',
	);

const boxed = (
	scroll: Scroll,
	count = COUNT,
	height = HEIGHT,
): string[] =>
	linesOf(
		<ScrollBox
			count={count}
			height={height}
			scroll={scroll}
			rowOf={rowOf}
			keyOf={keyOf}
		/>,
	);

const pressed = (
	scroll: Scroll,
	presses: readonly KeyPress[],
	count = COUNT,
	height = HEIGHT,
): Scroll =>
	dispatchKeys(scrollKeys(count, height), scroll, presses).state;

const rowsFrom = (from: number, size: number): string[] =>
	Array.from({ length: size }, (_, row) => `row ${from + row}`);

function Counted({ index }: { readonly index: number }): ReactNode {
	renders.set(index, (renders.get(index) ?? 0) + 1);
	return <Text wrap='truncate-end'>{`row ${index}`}</Text>;
}

const countedRow = (index: number): ReactNode => (
	<Counted index={index} />
);

const Marked = memo(function Marked({
	index,
	on,
}: {
	readonly index: number;
	readonly on: boolean;
}): ReactNode {
	renders.set(index, (renders.get(index) ?? 0) + 1);
	return (
		<Text wrap='truncate-end'>{`${on ? '>' : ' '} row ${index}`}</Text>
	);
});

/** A box over a pointed scroll, the row `windowOf` points at marked. */
function pointedBox(
	scroll: Scroll,
	count = COUNT,
	height = HEIGHT,
): string[] {
	const { at } = windowOf(scroll, count, height);
	return linesOf(
		<ScrollBox
			count={count}
			height={height}
			scroll={scroll}
			rowOf={index => (
				<Text wrap='truncate-end'>
					{`${index === at ? '>' : ' '} row ${index}`}
				</Text>
			)}
			keyOf={keyOf}
		/>,
	);
}

const markedFrom = (from: number, size: number, at: number): string[] =>
	Array.from(
		{ length: size },
		(_, row) => `${from + row === at ? '>' : ' '} row ${from + row}`,
	);

interface Ending {
	readonly onEnd: () => void;
}

const quits = <S,>(onEnd: () => void): Binding<S> => ({
	keys: ['q'],
	does: 'quits',
	act: () => {
		onEnd();
		return STOP;
	},
});

/**
 * MANY rows in a box HEIGHT tall under its own hook: counted rows from
 * one row function, or, pointed, rows marked by a row function that
 * changes with each move, as a select's does.
 */
function Scrolling({
	onEnd,
	pointed,
}: Ending & { readonly pointed: boolean }): ReactNode {
	const [scroll] = useScroll(
		MANY,
		HEIGHT,
		pointed ? { top: 0, at: 0 } : TOP,
	);
	useKeyed(0, () => [quits<number>(onEnd)]);
	return (
		<ScrollBox
			count={MANY}
			height={HEIGHT}
			scroll={scroll}
			rowOf={
				pointed
					? index => (
							<Marked
								index={index}
								on={index === scroll.at}
							/>
						)
					: countedRow
			}
			keyOf={keyOf}
		/>
	);
}

/** A row that says the name it was first drawn with beside its own. */
function Born({ name }: { readonly name: string }): ReactNode {
	const [born] = useState(name);
	return <Text wrap='truncate-end'>{`${name} born ${born}`}</Text>;
}

/** Named rows keyed by name, `i` putting a new one above them. */
function Growing({ onEnd }: Ending): ReactNode {
	const [names] = useKeyed<readonly string[]>(['a', 'b', 'c'], () => [
		{ keys: ['i'], does: 'inserts', act: now => ['new', ...now] },
		quits(onEnd),
	]);
	return (
		<ScrollBox
			count={names.length}
			height={HEIGHT}
			scroll={TOP}
			rowOf={index => <Born name={names[index] ?? ''} />}
			keyOf={index => names[index] ?? index}
		/>
	);
}

const presented = <P extends Ending>(
	view: (props: P) => ReactNode,
	more: Omit<P, 'onEnd'>,
	steps: readonly Step[],
): Promise<Driven<number | undefined>> =>
	drive(
		open(
			(stdin, stdout) =>
				presentView({
					io: { stdin, stdout, stderr: stdout },
					refusal: 'needs a terminal',
					view: () => Promise.resolve(view),
					props: (exit: Exit<number>) =>
						({ ...more, onEnd: () => exit.done(0) }) as P,
				}),
			{ columns: 40, rows: 24 },
		),
		steps,
	);

/** The rows that rendered again since `before`, among those it holds. */
const renderedAgain = (before: ReadonlyMap<number, number>): number[] =>
	[...before.keys()].filter(
		index => (renders.get(index) ?? 0) > (before.get(index) ?? 0),
	);

/** The renders counted before one ↓, sent once `first` is drawn. */
async function scrolledOnce(
	pointed: boolean,
	first: string,
	second: string,
): Promise<ReadonlyMap<number, number>> {
	renders.clear();
	let before: ReadonlyMap<number, number> = new Map();
	await presented(Scrolling, { pointed }, [
		{
			...shown(first, DOWN_KEY),
			act: () => {
				before = new Map(renders);
			},
		},
		shown(second, 'q'),
	]);
	return before;
}

describe('scrollKeys', () => {
	test('moves the pointed row where the scroll points, the window following only as far as it must', () => {
		const pointed: Scroll = { top: 0, at: 0 };
		expect(pressed(pointed, [DOWN])).toEqual({ top: 0, at: 1 });
		expect(
			pressed(
				pointed,
				Array.from({ length: 9 }, () => DOWN),
			),
		).toEqual({ top: 1, at: 9 });
		expect(pressed(pointed, [PAGE_DOWN])).toEqual({ top: 1, at: 9 });
		expect(pressed(pointed, [LAST])).toEqual({ top: 21, at: 29 });
		expect(pressed(pointed, [LAST, UP])).toEqual({ top: 21, at: 28 });
		expect(pressed(pointed, [LAST, PAGE_UP])).toEqual({
			top: 20,
			at: 20,
		});
		expect(pressed(pointed, [LAST, FIRST])).toEqual(pointed);
		expect(pressed(pointed, [UP])).toBe(pointed);
		const last = pressed(pointed, [LAST]);
		expect(pressed(last, [DOWN, PAGE_DOWN, LAST])).toBe(last);
	});

	test('moves the pointed row over rows that all fit, and lists no key where none can change the scroll', () => {
		expect(pressed({ top: 0, at: 0 }, [DOWN], 3, HEIGHT)).toEqual({
			top: 0,
			at: 1,
		});
		expect(scrollKeys(3, HEIGHT)(TOP)).toEqual([]);
		expect(scrollKeys(HEIGHT, HEIGHT)(TOP)).toEqual([]);
		expect(scrollKeys(1, HEIGHT)({ top: 0, at: 0 })).toEqual([]);
		expect(scrollKeys(0, HEIGHT)({ top: 0, at: 0 })).toEqual([]);
		expect(scrollKeys(COUNT, 0)(TOP)).toEqual([]);
	});

	test('brings a scroll left past the rows back within them, over one row too', () => {
		expect(pressed({ top: 50 }, [UP])).toEqual({ top: 20 });
		expect(pressed({ top: 50, at: 50 }, [UP])).toEqual({
			top: 21,
			at: 28,
		});
		const stale: Scroll = { top: 21, at: 29 };
		for (const press of [UP, DOWN, PAGE_DOWN, FIRST])
			expect(pressed(stale, [press], 1, HEIGHT)).toEqual({
				top: 0,
				at: 0,
			});
	});

	test('moves from row 0 where the pointed row is given as -1', () => {
		expect(pressed({ top: 0, at: -1 }, [UP])).toEqual({
			top: 0,
			at: 0,
		});
		expect(pressed({ top: 0, at: -1 }, [DOWN])).toEqual({
			top: 0,
			at: 1,
		});
	});

	test('names its keys on the hint line and in the ? list', () => {
		expect(hintsOf(scrollKeys(COUNT, HEIGHT)(TOP))).toEqual([
			['↑↓', 'scrolls'],
		]);
		expect(helpOf(scrollKeys(COUNT, HEIGHT)(TOP))).toEqual([
			['↑↓', 'scrolls a row'],
			['PgUp PgDn', 'scrolls a page'],
			['g G', 'jumps to the first or the last row'],
		]);
		expect(
			hintsOf(scrollKeys(COUNT, HEIGHT)({ top: 0, at: 0 })),
		).toEqual([['↑↓', 'moves']]);
	});
});

describe('scrolledTo', () => {
	test('moves the window only as far as the row takes it', () => {
		const middle: Scroll = { top: 10 };
		expect(scrolledTo(middle, 12, COUNT, HEIGHT)).toBe(middle);
		expect(scrolledTo(middle, 18, COUNT, HEIGHT)).toBe(middle);
		expect(scrolledTo(middle, 19, COUNT, HEIGHT)).toEqual({ top: 11 });
		expect(scrolledTo(middle, 4, COUNT, HEIGHT)).toEqual({ top: 4 });
		expect(scrolledTo(middle, 99, COUNT, HEIGHT)).toEqual({ top: 21 });
		expect(scrolledTo(middle, -3, COUNT, HEIGHT)).toEqual({ top: 0 });
	});

	test('points at the row where the scroll points at one, and answers the scroll as it is over no rows', () => {
		const pointed: Scroll = { top: 10, at: 12 };
		expect(scrolledTo(pointed, 25, COUNT, HEIGHT)).toEqual({
			top: 17,
			at: 25,
		});
		expect(scrolledTo(pointed, 99, COUNT, HEIGHT)).toEqual({
			top: 21,
			at: 29,
		});
		expect(scrolledTo(pointed, 12, COUNT, HEIGHT)).toBe(pointed);
		expect(scrolledTo(pointed, 4, 0, HEIGHT)).toBe(pointed);
	});
});

describe('windowOf', () => {
	const unpointed = (top: number, size: number, counted: boolean) => ({
		top,
		size,
		counted,
		at: undefined,
	});

	test('answers the first row shown and how many, a row kept for the count where they do not all fit', () => {
		expect(windowOf(TOP, COUNT, HEIGHT)).toEqual(unpointed(0, 9, true));
		expect(windowOf({ top: 99 }, COUNT, HEIGHT)).toEqual(
			unpointed(21, 9, true),
		);
		expect(windowOf({ top: 4 }, 3, HEIGHT)).toEqual(
			unpointed(0, 3, false),
		);
		expect(windowOf({ top: 4 }, COUNT, 1)).toEqual(
			unpointed(4, 1, false),
		);
		expect(windowOf(TOP, COUNT, 0)).toEqual(unpointed(0, 0, false));
	});

	test('reads a height and a top that are not whole as the whole rows below them', () => {
		expect(windowOf({ top: 2.5 }, COUNT, 4.5)).toEqual(
			unpointed(2, 3, true),
		);
		expect(pressed(TOP, [LAST], COUNT, 4.5)).toEqual({ top: 27 });
	});

	test('holds the pointed row within the rows and the window over it', () => {
		const pointing = (
			scroll: Scroll,
			count: number,
			height: number,
		) => {
			const { top, at } = windowOf(scroll, count, height);
			return [top, at];
		};

		expect(pointing({ top: 0, at: 20 }, COUNT, HEIGHT)).toEqual([
			12, 20,
		]);
		expect(pointing({ top: 0, at: 8 }, COUNT, 5)).toEqual([5, 8]);
		expect(pointing({ top: 0, at: 9 }, 11, HEIGHT)).toEqual([1, 9]);
		expect(pointing({ top: 21, at: 29 }, 12, HEIGHT)).toEqual([3, 11]);
		expect(pointing({ top: 0, at: -1 }, COUNT, HEIGHT)).toEqual([0, 0]);
		expect(pointing({ top: 0, at: 4 }, 0, HEIGHT)).toEqual([
			0,
			undefined,
		]);
	});
});

describe('ScrollBox', () => {
	test('a scroll box stays within its ends', () => {
		expect(boxed(TOP)).toEqual([...rowsFrom(0, 9), '  1 to 9 of 30']);
		for (const press of [UP, PAGE_UP, FIRST])
			expect(pressed(TOP, [press])).toBe(TOP);

		expect(boxed(pressed(TOP, [DOWN]))).toEqual([
			...rowsFrom(1, 9),
			'  2 to 10 of 30',
		]);
		expect(pressed(TOP, [DOWN, DOWN, UP])).toEqual({ top: 1 });
		expect(boxed(pressed(TOP, [PAGE_DOWN]))).toEqual([
			...rowsFrom(9, 9),
			'  10 to 18 of 30',
		]);
		expect(boxed(pressed(TOP, [PAGE_DOWN, PAGE_UP]))).toEqual(
			boxed(TOP),
		);

		const bottom = pressed(TOP, [LAST]);
		expect(boxed(bottom)).toEqual([
			...rowsFrom(21, 9),
			'  22 to 30 of 30',
		]);
		for (const press of [DOWN, PAGE_DOWN, LAST]) {
			const after = pressed(bottom, [press]);
			expect(after).toBe(bottom);
			expect(boxed(after)).toHaveLength(HEIGHT);
		}
		expect(boxed(pressed(bottom, [FIRST]))).toEqual(boxed(TOP));
	});

	test('draws every row and no count where they all fit', () => {
		expect(boxed(TOP, 3)).toEqual(rowsFrom(0, 3));
		expect(boxed(TOP, HEIGHT)).toEqual(rowsFrom(0, HEIGHT));
	});

	test('draws within its height however short: no count in one row, nothing in none', () => {
		expect(boxed(TOP, COUNT, 2)).toEqual(['row 0', '  1 to 1 of 30']);
		expect(boxed({ top: 4 }, COUNT, 1)).toEqual(['row 4']);
		expect(boxed(TOP, COUNT, 0)).toEqual(['']);
	});

	test('keeps the pointed row in view as it opens, as its height changes and as rows come and go', () => {
		expect(pointedBox({ top: 0, at: 20 })).toEqual([
			...markedFrom(12, 9, 20),
			'  13 to 21 of 30',
		]);

		const eighth: Scroll = { top: 0, at: 8 };
		expect(pointedBox(eighth)).toEqual([
			...markedFrom(0, 9, 8),
			'  1 to 9 of 30',
		]);
		expect(pointedBox(eighth, COUNT, 5)).toEqual([
			...markedFrom(5, 4, 8),
			'  6 to 9 of 30',
		]);

		const ninth: Scroll = { top: 0, at: 9 };
		expect(pointedBox(ninth, 10)).toEqual(markedFrom(0, 10, 9));
		expect(pointedBox(ninth, 11)).toEqual([
			...markedFrom(1, 9, 9),
			'  2 to 10 of 11',
		]);

		expect(pointedBox({ top: 21, at: 29 }, 12)).toEqual([
			...markedFrom(3, 9, 11),
			'  4 to 12 of 12',
		]);
	});

	test('says what is empty over no rows, or draws nothing', () => {
		expect(
			linesOf(
				<ScrollBox
					count={0}
					height={HEIGHT}
					scroll={TOP}
					rowOf={rowOf}
					keyOf={keyOf}
					empty='nothing yet'
				/>,
			),
		).toEqual(['  nothing yet']);
		expect(boxed(TOP, 0)).toEqual(['']);
	});

	test('cuts each row and its count at its width, and gives a row that wraps one line', () => {
		const wide = (index: number): ReactNode => (
			<Text
				wrap={index === 1 ? 'wrap' : 'truncate-end'}
			>{`row ${index} with more words than its width holds`}</Text>
		);

		const lines = linesOf(
			<ScrollBox
				count={123_456}
				height={4}
				scroll={{ top: 100_000 }}
				rowOf={wide}
				keyOf={keyOf}
			/>,
			12,
		);
		expect(lines).toHaveLength(4);
		for (const line of lines)
			expect(Bun.stringWidth(line)).toBeLessThanOrEqual(12);
		expect(lines[0]).toBe('row 100000 …');
		expect(lines[1]).toStartWith('row 100001');
		expect(lines[3]).toBe('  100001 to…');
		expect(
			linesOf(
				<ScrollBox
					count={0}
					height={4}
					scroll={TOP}
					rowOf={wide}
					keyOf={keyOf}
					empty='nothing to show here'
				/>,
				12,
			),
		).toEqual(['  nothing t…']);
	});

	test('a scroll box renders only what entered', async () => {
		const before = await scrolledOnce(
			false,
			'1 to 9 of 10000',
			'2 to 10 of 10000',
		);
		expect([...before.keys()]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
		expect(renderedAgain(before).length).toBeLessThanOrEqual(1);
		expect(renders.get(9)).toBe(1);
		expect(renders.size).toBe(HEIGHT);
	});

	test('renders the two rows a pointer moves between, through a memo row', async () => {
		const before = await scrolledOnce(true, '> row 0', '> row 1');
		expect(renderedAgain(before)).toEqual([0, 1]);
		expect(renders.size).toBe(HEIGHT - 1);
	});

	test('keeps each row its own by the key it is given as a row comes in above', async () => {
		const { screen } = await presented(Growing, {}, [
			shown('c born c', 'i'),
			shown('new born', 'q'),
		]);
		expect(screen.slice(screen.lastIndexOf('new born'))).toStartWith(
			'new born new\na born a\nb born b\nc born c',
		);
	});
});
