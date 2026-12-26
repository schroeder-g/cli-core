import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { renderToString, Text } from 'ink';
import { memo } from 'react';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { useKeyed } from '../hooks/useKeyed.ts';
import {
	scrolledTo,
	scrollKeys,
	windowOf,
} from '../hooks/useScroll.ts';
import type { Scroll } from '../hooks/useScroll.ts';
import { dispatchKeys, helpOf, hintsOf, STOP } from '../keys.ts';
import type { KeyPress } from '../keys.ts';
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

/** MANY counted rows in a box HEIGHT tall, its keys scrolling it. */
function Scrolling({
	onEnd,
}: {
	readonly onEnd: () => void;
}): ReactNode {
	const [scroll] = useKeyed<Scroll>(TOP, now => [
		...scrollKeys(MANY, HEIGHT)(now),
		{
			keys: ['q'],
			does: 'quits',
			act: () => {
				onEnd();
				return STOP;
			},
		},
	]);
	return (
		<ScrollBox
			count={MANY}
			height={HEIGHT}
			scroll={scroll}
			rowOf={countedRow}
			keyOf={keyOf}
		/>
	);
}

/**
 * MANY rows, the pointed one marked by a row function that changes with
 * each move, as a select's does.
 */
function Pointing({
	onEnd,
}: {
	readonly onEnd: () => void;
}): ReactNode {
	const [scroll] = useKeyed<Scroll>({ top: 0, at: 0 }, now => [
		...scrollKeys(MANY, HEIGHT)(now),
		{
			keys: ['q'],
			does: 'quits',
			act: () => {
				onEnd();
				return STOP;
			},
		},
	]);
	return (
		<ScrollBox
			count={MANY}
			height={HEIGHT}
			scroll={scroll}
			rowOf={index => (
				<Marked
					index={index}
					on={index === scroll.at}
				/>
			)}
			keyOf={keyOf}
		/>
	);
}

/** The rows that rendered again since `before`, among those it holds. */
const renderedAgain = (before: ReadonlyMap<number, number>): number[] =>
	[...before.keys()].filter(
		index => (renders.get(index) ?? 0) > (before.get(index) ?? 0),
	);

async function scrolledOnce(
	view: (props: { readonly onEnd: () => void }) => ReactNode,
	first: string,
	second: string,
): Promise<ReadonlyMap<number, number>> {
	renders.clear();
	let before: ReadonlyMap<number, number> = new Map();
	await drive(
		open(
			(stdin, stdout) =>
				presentView({
					io: { stdin, stdout, stderr: stdout },
					refusal: 'needs a terminal',
					view: () => Promise.resolve(view),
					props: (exit: Exit<number>) => ({
						onEnd: () => exit.done(0),
					}),
				}),
			{ columns: 40, rows: 24 },
		),
		[
			{
				...shown(first, DOWN_KEY),
				act: () => {
					before = new Map(renders);
				},
			},
			shown(second, 'q'),
		],
	);
	return before;
}

describe('scrollKeys', () => {
	test('moves the window a row, a page and to either end', () => {
		expect(pressed(TOP, [DOWN])).toEqual({ top: 1 });
		expect(pressed(TOP, [DOWN, DOWN, UP])).toEqual({ top: 1 });
		expect(pressed(TOP, [PAGE_DOWN])).toEqual({ top: 9 });
		expect(pressed(TOP, [PAGE_DOWN, PAGE_DOWN, PAGE_UP])).toEqual({
			top: 9,
		});
		expect(pressed(TOP, [LAST])).toEqual({ top: 21 });
		expect(pressed(TOP, [LAST, FIRST])).toEqual(TOP);
	});

	test('answers the scroll it was handed where a key moves nothing', () => {
		const bottom = pressed(TOP, [LAST]);
		for (const press of [UP, PAGE_UP, FIRST])
			expect(pressed(TOP, [press])).toBe(TOP);
		for (const press of [DOWN, PAGE_DOWN, LAST])
			expect(pressed(bottom, [press])).toBe(bottom);
	});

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

	test('moves the pointed row over rows that all fit, and lists no key where nothing can move', () => {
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

	test('brings a scroll left past the rows back within them', () => {
		expect(pressed({ top: 50 }, [UP], COUNT, HEIGHT)).toEqual({
			top: 20,
		});
		expect(pressed({ top: 50, at: 50 }, [UP], COUNT, HEIGHT)).toEqual({
			top: 21,
			at: 28,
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

	test('points at the row where the scroll points at one', () => {
		expect(scrolledTo({ top: 10, at: 12 }, 25, COUNT, HEIGHT)).toEqual({
			top: 17,
			at: 25,
		});
		expect(scrolledTo({ top: 10, at: 12 }, 99, COUNT, HEIGHT)).toEqual({
			top: 21,
			at: 29,
		});
		const pointed: Scroll = { top: 10, at: 12 };
		expect(scrolledTo(pointed, 12, COUNT, HEIGHT)).toBe(pointed);
	});
});

describe('windowOf', () => {
	test('answers the first row shown and how many, a row kept for the count where they do not all fit', () => {
		expect(windowOf(TOP, COUNT, HEIGHT)).toEqual({ top: 0, size: 9 });
		expect(windowOf({ top: 99 }, COUNT, HEIGHT)).toEqual({
			top: 21,
			size: 9,
		});
		expect(windowOf({ top: 4 }, 3, HEIGHT)).toEqual({
			top: 0,
			size: 3,
		});
		expect(windowOf(TOP, COUNT, 1)).toEqual({ top: 0, size: 1 });
		expect(windowOf(TOP, COUNT, 0)).toEqual({ top: 0, size: 0 });
	});
});

describe('ScrollBox', () => {
	test('a scroll box stays within its ends', () => {
		expect(boxed(TOP)).toEqual([...rowsFrom(0, 9), '  1 to 9 of 30']);

		const held = pressed(TOP, [UP]);
		expect(held).toBe(TOP);
		expect(pressed(TOP, [PAGE_UP, FIRST])).toBe(TOP);

		expect(boxed(pressed(TOP, [DOWN]))).toEqual([
			...rowsFrom(1, 9),
			'  2 to 10 of 30',
		]);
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
		expect(
			boxed(pressed(TOP, [PAGE_DOWN, PAGE_DOWN, PAGE_DOWN])),
		).toEqual(boxed(bottom));
		expect(boxed(pressed(bottom, [FIRST]))).toEqual(boxed(TOP));
	});

	test('draws every row and no count where they all fit', () => {
		expect(boxed(TOP, 3)).toEqual(rowsFrom(0, 3));
		expect(boxed(TOP, HEIGHT)).toEqual(rowsFrom(0, HEIGHT));
	});

	test('draws within its height however short, and a scroll past its rows at their end', () => {
		expect(boxed(TOP, COUNT, 2)).toEqual(['row 0', '  1 to 1 of 30']);
		expect(boxed({ top: 4 }, COUNT, 1)).toEqual(['row 4']);
		expect(boxed(TOP, COUNT, 0)).toEqual(['']);
		expect(boxed({ top: 99 })).toEqual([
			...rowsFrom(21, 9),
			'  22 to 30 of 30',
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

	test('cuts each row and its count at its width, a row that wraps to its first line', () => {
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
			Scrolling,
			'1 to 9 of 10000',
			'2 to 10 of 10000',
		);
		expect([...before.keys()]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
		expect(renderedAgain(before).length).toBeLessThanOrEqual(1);
		expect(renders.get(9)).toBe(1);
		expect(renders.size).toBe(HEIGHT);
	});

	test('renders the two rows a pointer moves between, through a memo row', async () => {
		const before = await scrolledOnce(Pointing, '> row 0', '> row 1');
		expect(renderedAgain(before)).toEqual([0, 1]);
		expect(renders.size).toBe(HEIGHT - 1);
	});
});
