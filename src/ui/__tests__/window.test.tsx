import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { renderToString } from 'ink';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { useKeyed } from '../hooks/useKeyed.ts';
import { STOP } from '../keys.ts';
import { PointedWindow } from '../molecules/PointedWindow.tsx';
import { moved, pointedIn } from '../pointer.ts';
import type { Pointer } from '../pointer.ts';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

const TEN = Array.from({ length: 10 }, (_, at) => `line ${at}`);

/** Two headings, each over the rows below it. */
const GROUPED = ['A', '  a1', '  a2', 'B', '  b1', '  b2', '  b3'];

const GROUPED_ROWS = [1, 2, 4, 5, 6];

const HEADINGS = [0, 3];

const headingOf = (line: number) =>
	HEADINGS.findLast(heading => heading < line);

const linesOf = (drawn: ReactNode): string[] =>
	stripVTControlCharacters(
		renderToString(drawn, { columns: 40 }),
	).split('\n');

describe('pointedIn', () => {
	const pointer: Pointer = { key: 'b', at: 1 };

	test('follows its key as the rows reorder', () => {
		expect(pointedIn(['a', 'b', 'c'], pointer)).toBe(1);
		expect(pointedIn(['c', 'a', 'b'], pointer)).toBe(2);
	});

	test('keeps its place once its row is gone, within the rows left', () => {
		expect(pointedIn(['a', 'c', 'd'], pointer)).toBe(1);
		expect(pointedIn(['a'], pointer)).toBe(0);
		expect(pointedIn(['x', 'y'], { key: undefined, at: 5 })).toBe(1);
	});

	test('points at nothing over no rows', () => {
		expect(pointedIn([], pointer)).toBe(-1);
	});
});

describe('moved', () => {
	test('steps to the row beside the one pointed, keyed by it, and stops at either end', () => {
		const keys = ['a', 'b', 'c'];
		expect(moved(keys, { key: 'b', at: 1 }, 1)).toEqual({
			key: 'c',
			at: 2,
		});
		expect(moved(['c', 'b', 'a'], { key: 'b', at: 0 }, -1)).toEqual({
			key: 'c',
			at: 0,
		});
		expect(moved(keys, { key: 'c', at: 2 }, 1)).toEqual({
			key: 'c',
			at: 2,
		});
	});

	test('leaves the pointer as it is over no rows', () => {
		const pointer: Pointer = { key: 'a', at: 3 };
		expect(moved([], pointer, 1)).toBe(pointer);
	});
});

describe('PointedWindow', () => {
	test('draws every line, the pointed one marked, and no count where they all fit', () => {
		expect(
			linesOf(
				<PointedWindow
					head={['name']}
					lines={['alpha', 'beta']}
					at={1}
					height={3}
					empty='none'
				/>,
			),
		).toEqual(['  name', '  alpha', '▸ beta']);
	});

	test('scrolls to the pointed line within its height, its count on the last row', () => {
		expect(
			linesOf(
				<PointedWindow
					lines={TEN}
					at={7}
					height={5}
					empty='none'
				/>,
			),
		).toEqual([
			'  line 4',
			'  line 5',
			'  line 6',
			'▸ line 7',
			'  5 to 8 of 10',
		]);
	});

	test("keeps the pointed row's heading in view and counts the rows, not the lines", () => {
		const grouped = (at: number, height: number) =>
			linesOf(
				<PointedWindow
					lines={GROUPED}
					at={at}
					height={height}
					empty='none'
					headingOf={headingOf}
					rowLines={GROUPED_ROWS}
				/>,
			);

		expect(grouped(4, 4)).toEqual([
			'    a2',
			'  B',
			'▸   b1',
			'  2 to 3 of 5',
		]);
		expect(grouped(6, 4)).toEqual([
			'  B',
			'    b2',
			'▸   b3',
			'  4 to 5 of 5',
		]);
		expect(grouped(6, 2)).toEqual(['▸   b3', '  5 to 5 of 5']);
	});

	test('says what is empty under its head, and points at nothing at -1', () => {
		expect(
			linesOf(
				<PointedWindow
					head={['name']}
					lines={[]}
					at={-1}
					height={4}
					empty='nothing yet'
				/>,
			),
		).toEqual(['  name', '  nothing yet']);
		expect(
			linesOf(
				<PointedWindow
					lines={['alpha']}
					at={-1}
					height={4}
					empty='none'
				/>,
			),
		).toEqual(['  alpha']);
	});

	test('moves only as far as the pointed line takes it', async () => {
		const { screen } = await drive(
			open(
				(stdin, stdout) =>
					presentView({
						io: { stdin, stdout, stderr: stdout },
						refusal: 'needs a terminal',
						view: () => Promise.resolve(Scrolled),
						props: (exit: Exit<number>) => ({
							onEnd: (at: number) => exit.done(at),
						}),
					}),
				{ columns: 40, rows: 24 },
			),
			[
				shown('line 0', 'jjjjjjj'),
				shown('▸ line 7', 'kk'),
				shown('▸ line 5', 'q'),
			],
		);
		const last = screen.slice(screen.lastIndexOf('line 4'));
		expect(last).toMatch(/^line 4\n▸ line 5\n {2}line 6\n {2}line 7\n/);
	});
});

/** TEN in a window five rows tall, j and k moving its pointer. */
function Scrolled({
	onEnd,
}: {
	readonly onEnd: (at: number) => void;
}): ReactNode {
	const [at] = useKeyed(0, () => [
		{ keys: ['j'], does: 'down', act: now => Math.min(9, now + 1) },
		{ keys: ['k'], does: 'up', act: now => Math.max(0, now - 1) },
		{
			keys: ['q'],
			does: 'quits',
			act: now => {
				onEnd(now);
				return STOP;
			},
		},
	]);
	return (
		<PointedWindow
			lines={TEN}
			at={at}
			height={5}
			empty='none'
		/>
	);
}
