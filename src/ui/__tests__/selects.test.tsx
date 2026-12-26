import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { Box, renderToString } from 'ink';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { Notice } from '../atoms/Notice.tsx';
import { useKeyed } from '../hooks/useKeyed.ts';
import {
	multiSelecting,
	multiSelectKeys,
	selecting,
	selectKeys,
} from '../hooks/useSelect.ts';
import type {
	MultiSelecting,
	Selecting,
	SelectOption,
} from '../hooks/useSelect.ts';
import { dispatchKeys, helpOf, hintsOf } from '../keys.ts';
import type { KeyPress } from '../keys.ts';
import { MultiSelect } from '../MultiSelect.tsx';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';
import { Select } from '../Select.tsx';

const DOWN_KEY = '\u001b[B';

const UP: KeyPress = { key: 'up' };

const DOWN: KeyPress = { key: 'down' };

const PAGE_UP: KeyPress = { key: 'pageup' };

const PAGE_DOWN: KeyPress = { key: 'pagedown' };

const FIRST: KeyPress = { text: 'g' };

const LAST: KeyPress = { text: 'G' };

const ENTER: KeyPress = { key: 'enter' };

const ESC: KeyPress = { key: 'esc' };

const SPACE: KeyPress = { text: ' ' };

/** The rows of the select every scrolled test moves through. */
const COUNT = 30;

const HEIGHT = 10;

const SOME: readonly SelectOption[] = [
	{ value: 'a', label: 'Apple' },
	{ value: 'b', label: 'Banana', disabled: true },
	{ value: 'c', label: 'Cherry', description: 'in season' },
];

const NONE: readonly SelectOption[] = [
	{ value: 'a', label: 'Apple', disabled: true },
	{ value: 'b', label: 'Banana', disabled: true },
];

const FOUR: readonly SelectOption[] = [
	{ value: 'a', label: 'Apple' },
	{ value: 'b', label: 'Banana' },
	{ value: 'c', label: 'Cherry' },
	{ value: 'd', label: 'Damson' },
];

/** COUNT options, every third one from the second disabled. */
const MANY: readonly SelectOption<number>[] = Array.from(
	{ length: COUNT },
	(_, index) => ({
		value: index,
		label: `option ${index}`,
		disabled: index % 3 === 1,
	}),
);

/** What a select told its screen, in the order it told it. */
interface Told<V> {
	readonly picked: V[];
	readonly submitted: (readonly V[])[];
	readonly refused: string[];
	cancelled: number;
}

const told = <V,>(): Told<V> => ({
	picked: [],
	submitted: [],
	refused: [],
	cancelled: 0,
});

function picking<V>(
	options: readonly SelectOption<V>[],
	presses: readonly KeyPress[],
	height?: number,
	from: Selecting = selecting(options, height),
): { readonly state: Selecting; readonly heard: Told<V> } {
	const heard = told<V>();
	const { state } = dispatchKeys(
		selectKeys(options, {
			onPick: value => heard.picked.push(value),
			onCancel: () => {
				heard.cancelled += 1;
			},
			...(height === undefined ? {} : { height }),
		}),
		from,
		presses,
	);
	return { state, heard };
}

function choosing<V>(
	options: readonly SelectOption<V>[],
	presses: readonly KeyPress[],
	counts: { readonly least?: number; readonly most?: number } = {},
	from: MultiSelecting<V> = multiSelecting(options),
): { readonly state: MultiSelecting<V>; readonly heard: Told<V> } {
	const heard = told<V>();
	const { state } = dispatchKeys(
		multiSelectKeys(options, {
			...counts,
			onSubmit: values => heard.submitted.push(values),
			onCancel: () => {
				heard.cancelled += 1;
			},
			onRefused: words => heard.refused.push(words),
		}),
		from,
		presses,
	);
	return { state, heard };
}

const linesOf = (drawn: ReactNode, columns = 40): string[] =>
	stripVTControlCharacters(renderToString(drawn, { columns })).split(
		'\n',
	);

/** A multi-select of at most two over FOUR, its refusals in a notice. */
function Choosing({
	onEnd,
}: {
	readonly onEnd: (values: readonly string[]) => void;
}): ReactNode {
	const [notice, setNotice] = useState<string | undefined>(undefined);
	const [state] = useKeyed(
		multiSelecting(FOUR),
		multiSelectKeys(FOUR, {
			most: 2,
			onSubmit: onEnd,
			onCancel: () => onEnd([]),
			onRefused: setNotice,
		}),
	);
	return (
		<Box flexDirection='column'>
			<MultiSelect
				options={FOUR}
				state={state}
			/>
			<Notice text={notice} />
		</Box>
	);
}

describe('Select', () => {
	test('a select skips disabled options', () => {
		expect(selecting(SOME)).toEqual({ top: 0, at: 0, answered: false });
		expect(picking(SOME, [DOWN]).state.at).toBe(2);
		expect(picking(SOME, [DOWN, UP]).state.at).toBe(0);

		const first = selecting(SOME);
		expect(picking(SOME, [UP], undefined, first).state).toBe(first);
		const last = picking(SOME, [DOWN]).state;
		expect(picking(SOME, [DOWN], undefined, last).state).toBe(last);

		const none = selecting(NONE);
		expect(none.at).toBeUndefined();
		const unpointed = picking(NONE, [DOWN, UP, ENTER], undefined, none);
		expect(unpointed.state).toBe(none);
		expect(unpointed.heard.picked).toEqual([]);
		expect(
			selectKeys(NONE, { onPick: () => {}, onCancel: () => {} })(
				none,
			).map(binding => binding.keys),
		).toEqual([['esc']]);

		const picked = picking(SOME, [DOWN, ENTER, ENTER, UP, ENTER, ESC]);
		expect(picked.heard.picked).toEqual(['c']);
		expect(picked.heard.cancelled).toBe(0);
		expect(picked.state).toEqual({ top: 0, at: 2, answered: true });

		const cancelled = picking(SOME, [ESC, ESC, ENTER]);
		expect(cancelled.heard.cancelled).toBe(1);
		expect(cancelled.heard.picked).toEqual([]);
	});

	test('pages and jumps land on an option that can be picked', () => {
		const at = (presses: readonly KeyPress[]): number | undefined =>
			picking(MANY, presses, HEIGHT).state.at;

		expect(at([])).toBe(0);
		expect(at([DOWN])).toBe(2);
		// A page is the nine rows shown.
		expect(at([PAGE_DOWN])).toBe(9);
		expect(at([DOWN, PAGE_DOWN])).toBe(11);
		expect(at([DOWN, DOWN, PAGE_DOWN])).toBe(12);
		expect(at([LAST])).toBe(29);
		expect(at([LAST, UP, PAGE_DOWN])).toBe(29);
		expect(at([LAST, PAGE_UP])).toBe(20);
		expect(at([LAST, FIRST])).toBe(0);

		const ends: readonly SelectOption[] = [
			{ value: 'a', label: 'a', disabled: true },
			{ value: 'b', label: 'b' },
			{ value: 'c', label: 'c' },
			{ value: 'd', label: 'd', disabled: true },
		];
		expect(selecting(ends).at).toBe(1);
		expect(picking(ends, [LAST]).state.at).toBe(2);
		expect(picking(ends, [LAST, FIRST]).state.at).toBe(1);
		// A page that lands on a disabled end comes back to the nearest.
		expect(picking(ends, [PAGE_UP]).state.at).toBe(1);
		expect(picking(ends, [PAGE_DOWN]).state.at).toBe(2);
	});

	test('keeps the pointed row in view, the window moving only as far as it must', () => {
		const after = (presses: readonly KeyPress[]): Selecting =>
			picking(MANY, presses, HEIGHT).state;

		expect(after([DOWN, DOWN, DOWN, DOWN, DOWN])).toMatchObject({
			top: 0,
			at: 8,
		});
		expect(after([PAGE_DOWN])).toMatchObject({ top: 1, at: 9 });
		expect(after([LAST])).toMatchObject({ top: 21, at: 29 });
		expect(after([LAST, UP])).toMatchObject({ top: 21, at: 27 });
		expect(after([LAST, PAGE_UP, UP])).toMatchObject({
			top: 18,
			at: 18,
		});

		// A first option that can be pointed below the window opens in view.
		const late: readonly SelectOption[] = [
			{ value: 'a', label: 'a', disabled: true },
			{ value: 'b', label: 'b', disabled: true },
			{ value: 'c', label: 'c', disabled: true },
			{ value: 'd', label: 'd' },
		];
		expect(selecting(late, 3)).toEqual({
			top: 2,
			at: 3,
			answered: false,
		});
	});

	test('names its keys, and none that can do nothing', () => {
		const table = selectKeys(SOME, {
			onPick: () => {},
			onCancel: () => {},
		});
		expect(hintsOf(table(selecting(SOME)))).toEqual([
			['↑↓', 'moves'],
			['enter', 'picks'],
			['esc', 'cancels'],
		]);
		expect(helpOf(table(selecting(SOME)))).toEqual([
			['↑↓', 'moves to the next option'],
			['PgUp PgDn', 'moves a page'],
			['g G', 'jumps to the first or the last option'],
			['enter', 'picks'],
			['esc', 'cancels'],
		]);
		const one: readonly SelectOption[] = [
			{ value: 'a', label: 'Apple' },
			{ value: 'b', label: 'Banana', disabled: true },
		];
		expect(
			hintsOf(
				selectKeys(one, { onPick: () => {}, onCancel: () => {} })(
					selecting(one),
				),
			),
		).toEqual([
			['enter', 'picks'],
			['esc', 'cancels'],
		]);
		expect(table({ ...selecting(SOME), answered: true })).toEqual([]);
	});

	test('draws the pointer, a description and the options that scrolled into view', () => {
		expect(
			linesOf(
				<Select
					options={SOME}
					state={selecting(SOME)}
				/>,
			),
		).toEqual(['▸ Apple', '  Banana', '  Cherry  in season']);
		expect(
			linesOf(
				<Select
					options={NONE}
					state={selecting(NONE)}
				/>,
			),
		).toEqual(['  Apple', '  Banana']);
		expect(
			linesOf(
				<Select
					options={MANY}
					state={picking(MANY, [LAST], 4).state}
					height={4}
				/>,
			),
		).toEqual([
			'  option 27',
			'  option 28',
			'▸ option 29',
			'  28 to 30 of 30',
		]);
		expect(
			linesOf(
				<Select
					options={[]}
					state={selecting([])}
				/>,
			),
		).toEqual(['']);
	});

	test('cuts every row at its width', () => {
		const wide: readonly SelectOption[] = Array.from(
			{ length: 5 },
			(_, index) => ({
				value: `${index}`,
				label: `日本語 option number ${index}`,
				description: 'with a description wider than the row',
			}),
		);
		for (const drawn of [
			<Select
				key='select'
				options={wide}
				state={selecting(wide, 4)}
				height={4}
				width={12}
			/>,
			<MultiSelect
				key='multi'
				options={wide}
				state={multiSelecting(wide, 4, ['1'])}
				height={4}
				width={12}
			/>,
		]) {
			const lines = linesOf(drawn, 12);
			expect(lines).toHaveLength(4);
			for (const line of lines)
				expect(Bun.stringWidth(line)).toBeLessThanOrEqual(12);
			expect(lines[0]).toEndWith('…');
		}
		const edge = linesOf(
			<Select
				options={wide}
				state={selecting(wide)}
			/>,
			10,
		);
		for (const line of edge)
			expect(Bun.stringWidth(line)).toBeLessThanOrEqual(10);
	});
});

describe('MultiSelect', () => {
	test('a multi-select holds its counts', () => {
		const two = choosing(FOUR, [SPACE, DOWN, SPACE], { most: 2 });
		expect([...two.state.chosen]).toEqual(['a', 'b']);
		expect(two.heard.refused).toEqual([]);

		const third = choosing(
			FOUR,
			[DOWN, DOWN, SPACE],
			{ most: 2 },
			{
				...two.state,
			},
		);
		expect(third.heard.refused).toEqual(['at most 2 can be picked']);
		expect(third.state.chosen).toBe(two.state.chosen);
		expect(third.state.answered).toBe(false);

		// At the most, a chosen option is still let go.
		const fewer = choosing(FOUR, [SPACE], { most: 2 }, two.state);
		expect([...fewer.state.chosen]).toEqual(['a']);
		expect(fewer.heard.refused).toEqual([]);

		const empty = choosing(FOUR, [ENTER, ENTER], { least: 1 });
		expect(empty.heard.refused).toEqual([
			'pick at least 1',
			'pick at least 1',
		]);
		expect(empty.heard.submitted).toEqual([]);
		expect(empty.state.answered).toBe(false);

		const ordered = choosing(
			FOUR,
			[LAST, SPACE, UP, UP, SPACE, FIRST, SPACE, ENTER, ENTER, SPACE],
			{ least: 1, most: 3 },
		);
		expect(ordered.heard.submitted).toEqual([['a', 'b', 'd']]);
		expect(ordered.heard.refused).toEqual([]);
		expect(ordered.state.answered).toBe(true);
		expect([...ordered.state.chosen]).toEqual(['d', 'b', 'a']);
	});

	test('skips disabled options, submits none where no least is set, and cancels once', () => {
		const skipped = choosing(SOME, [DOWN, SPACE, ENTER]);
		expect(skipped.heard.submitted).toEqual([['c']]);

		const none = choosing(SOME, [ENTER]);
		expect(none.heard.submitted).toEqual([[]]);
		expect(none.heard.refused).toEqual([]);

		const unpointed = choosing(NONE, [SPACE, ENTER]);
		expect(unpointed.heard.submitted).toEqual([[]]);
		expect(unpointed.state.chosen.size).toBe(0);

		const cancelled = choosing(SOME, [SPACE, ESC, ESC, ENTER]);
		expect(cancelled.heard.cancelled).toBe(1);
		expect(cancelled.heard.submitted).toEqual([]);
	});

	test('starts from the values it is given, and answers them in option order', () => {
		const from = multiSelecting(SOME, undefined, ['c', 'b']);
		expect([...from.chosen]).toEqual(['c', 'b']);
		const kept = choosing(SOME, [SPACE, ENTER], {}, from);
		expect(kept.heard.submitted).toEqual([['a', 'b', 'c']]);
	});

	test('names its keys', () => {
		const table = multiSelectKeys(FOUR, {
			onSubmit: () => {},
			onCancel: () => {},
			onRefused: () => {},
		});
		expect(hintsOf(table(multiSelecting(FOUR)))).toEqual([
			['↑↓', 'moves'],
			['space', 'toggles'],
			['enter', 'submits'],
			['esc', 'cancels'],
		]);
		expect(table({ ...multiSelecting(FOUR), answered: true })).toEqual(
			[],
		);
	});

	test('draws a mark on each chosen option and keeps its cells on the others', () => {
		expect(
			linesOf(
				<MultiSelect
					options={SOME}
					state={choosing(SOME, [DOWN, SPACE]).state}
				/>,
			),
		).toEqual(['    Apple', '    Banana', '▸ ✓ Cherry  in season']);
	});

	test('says a refusal in the notice of the screen that holds it', async () => {
		const done = await drive(
			open(
				(stdin, stdout) =>
					presentView({
						io: { stdin, stdout, stderr: stdout },
						refusal: 'needs a terminal',
						view: () => Promise.resolve(Choosing),
						props: (exit: Exit<readonly string[]>) => ({
							onEnd: (values: readonly string[]) => exit.done(values),
						}),
					}),
				{ columns: 40, rows: 24 },
			),
			[
				shown('▸   Apple', ' '),
				shown('▸ ✓ Apple', DOWN_KEY),
				shown('▸   Banana', ' '),
				shown('▸ ✓ Banana', DOWN_KEY),
				shown('▸   Cherry', ' '),
				shown('at most 2 can be picked', '\r'),
			],
		);
		expect(done.result).toEqual(['a', 'b']);
	});
});
