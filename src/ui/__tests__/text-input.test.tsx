import { describe, expect, mock, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { Box, renderToString, Text } from 'ink';
import type { Key } from 'ink';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { textInputKeys, useTextInput } from '../hooks/useTextInput.ts';
import { dispatchKeys, hintsOf, keyPressesOf } from '../keys.ts';
import type { KeyPress } from '../keys.ts';
import { TextInput } from '../molecules/TextInput.tsx';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';
import {
	erased,
	masked,
	movedBy,
	movedTo,
	sliceWithin,
	textEditOf,
	typed,
} from '../text-edit.ts';
import type { TextEdit } from '../text-edit.ts';

/** A key event with no key named, as Ink reads plain text. */
const PLAIN: Key = {
	upArrow: false,
	downArrow: false,
	leftArrow: false,
	rightArrow: false,
	pageDown: false,
	pageUp: false,
	home: false,
	end: false,
	return: false,
	escape: false,
	ctrl: false,
	shift: false,
	tab: false,
	backspace: false,
	delete: false,
	meta: false,
	super: false,
	hyper: false,
	capsLock: false,
	numLock: false,
};

/** One cluster of two code points, two cells wide. */
const THUMB = '👍🏽';

/** `e` and a combining acute: one cluster of two code points, one cell. */
const ACUTE = 'e\u0301';

/** Forty cells, each a different character from its neighbours. */
const FORTY = 'abcdefghijklmnopqrstuvwxyz0123456789ABCD';

const WIDTH = 10;

const LEFT: KeyPress = { key: 'left' };

const RIGHT: KeyPress = { key: 'right' };

const HOME: KeyPress = { key: 'home' };

const END: KeyPress = { key: 'end' };

const BACKSPACE: KeyPress = { key: 'backspace' };

const ENTER: KeyPress = { key: 'enter' };

const ESC: KeyPress = { key: 'esc' };

/** A run written at once, as the presses a key table is handed. */
const pasted = (run: string): KeyPress[] => keyPressesOf(run, PLAIN);

const at = (value: string, cursor: number): TextEdit => ({
	value,
	cursor,
});

/** The row a text input draws in `WIDTH` cells, up to a `|` after it. */
function rowOf(input: ReactNode): string {
	const [line = ''] = stripVTControlCharacters(
		renderToString(
			<Box>
				{input}
				<Text>|</Text>
			</Box>,
			{ columns: 40 },
		),
	).split('\n');
	expect(line.endsWith('|')).toBe(true);
	return line.slice(0, -1);
}

/** A named field that ends on what it submits, or on `cancelled`. */
function Field({
	onEnd,
}: {
	readonly onEnd: (value: string) => void;
}): ReactNode {
	const [edit] = useTextInput({
		onSubmit: onEnd,
		onCancel: () => onEnd('cancelled'),
		initial: 'ac',
	});
	return (
		<Box>
			<Text>{'name '}</Text>
			<TextInput
				edit={edit}
				width={WIDTH}
			/>
			<Text>{`| at ${edit.cursor}`}</Text>
		</Box>
	);
}

describe('a text edit', () => {
	test('starts with its cursor past the last cluster', () => {
		expect(textEditOf('')).toEqual(at('', 0));
		expect(textEditOf(`a${THUMB}${ACUTE}`)).toEqual(
			at(`a${THUMB}${ACUTE}`, 3),
		);
	});

	test('types at the start, in the middle and at the end', () => {
		expect(typed(at('bc', 0), 'a')).toEqual(at('abc', 1));
		expect(typed(at('ac', 1), 'b')).toEqual(at('abc', 2));
		expect(typed(at('ab', 2), 'c')).toEqual(at('abc', 3));
		expect(typed(at(`${THUMB}c`, 1), 'ab')).toEqual(
			at(`${THUMB}abc`, 3),
		);
	});

	test('joins a code point typed after its base into one step', () => {
		const thumb = Array.from(THUMB).reduce(typed, at('ab', 1));
		expect(thumb).toEqual(at(`a${THUMB}b`, 2));
		expect(typed(at('eb', 1), '\u0301')).toEqual(at(`${ACUTE}b`, 1));
	});

	test('erases the whole cluster before the cursor, and nothing at the start', () => {
		expect(erased(at(`a${THUMB}b`, 2))).toEqual(at('ab', 1));
		expect(erased(at(`a${ACUTE}`, 2))).toEqual(at('a', 1));
		const start = at('ab', 0);
		expect(erased(start)).toBe(start);
	});

	test('moves a cluster a step, held within the value', () => {
		const end = textEditOf(`a${THUMB}`);
		expect(movedBy(end, -1)).toEqual(at(`a${THUMB}`, 1));
		expect(movedBy(end, -5)).toEqual(at(`a${THUMB}`, 0));
		expect(movedBy(end, 1)).toBe(end);
		const start = at('ab', 0);
		expect(movedBy(start, -1)).toBe(start);
	});

	test('moves to the start and to the end', () => {
		expect(movedTo(at('abc', 2), 0)).toEqual(at('abc', 0));
		expect(movedTo(at('abc', 1), Infinity)).toEqual(at('abc', 3));
		const end = textEditOf('abc');
		expect(movedTo(end, Infinity)).toBe(end);
	});

	test('holds a cursor set past either end within the value', () => {
		expect(typed(at('ab', 9), 'c')).toEqual(at('abc', 3));
		expect(erased(at('ab', 9))).toEqual(at('a', 1));
		expect(movedBy(at('ab', -4), 1)).toEqual(at('ab', 1));
	});

	test('masks each cluster with one character, the cursor where it was', () => {
		expect(masked(at(`a${THUMB}${ACUTE}`, 2), '*')).toEqual(
			at('***', 2),
		);
	});
});

describe('a text slice', () => {
	test('is the whole value where it fits, with a cell past it for a cursor at the end', () => {
		expect(sliceWithin(at('abc', 1), WIDTH)).toEqual({
			before: 'a',
			at: 'b',
			after: 'c',
		});
		expect(sliceWithin(textEditOf('abc'), WIDTH)).toEqual({
			before: 'abc',
			at: ' ',
			after: '',
		});
	});

	test('takes two cells for a wide cluster and one cursor step', () => {
		const wide = `${THUMB.repeat(8)}`;
		for (const cursor of [0, 3, 7, 8]) {
			const slice = sliceWithin(at(wide, cursor), WIDTH);
			const row = slice.before + slice.at + slice.after;
			expect(Bun.stringWidth(row)).toBeLessThanOrEqual(WIDTH);
			expect(slice.at).toBe(cursor === 8 ? ' ' : THUMB);
		}
		expect(sliceWithin(at(wide, 0), WIDTH)).toEqual({
			before: '',
			at: THUMB,
			after: THUMB.repeat(4),
		});
	});

	test('draws a wide cluster an edge cuts as a space', () => {
		expect(sliceWithin(at(`a${THUMB}bcdefghijk`, 3), 5)).toEqual({
			before: ' b',
			at: 'c',
			after: 'de',
		});
		expect(sliceWithin(at(THUMB, 0), 1)).toEqual({
			before: '',
			at: ' ',
			after: '',
		});
	});

	test('is empty in no cells', () => {
		expect(sliceWithin(textEditOf('abc'), 0)).toEqual({
			before: '',
			at: '',
			after: '',
		});
	});
});

describe('a text input edits at its cursor', () => {
	const keysOf = (
		presses: readonly KeyPress[],
		from: TextEdit = textEditOf(''),
	) => {
		const onSubmit = mock((_value: string) => {});
		const onCancel = mock(() => {});
		const done = dispatchKeys(
			textInputKeys({ onSubmit, onCancel }),
			from,
			presses,
		);
		return { ...done, onSubmit, onCancel };
	};

	test('follows characters, backspace, ← →, home and end', () => {
		const { state } = keysOf([
			...pasted('ac'),
			LEFT,
			{ text: 'b' },
			HOME,
			{ text: '>' },
			END,
			{ text: 'de' },
			BACKSPACE,
			LEFT,
			LEFT,
			RIGHT,
			{ text: ' ' },
		]);
		expect(state).toEqual(at('>abc d', 5));
	});

	test('takes a pasted run as presses, a wide character and a combining mark one step each', () => {
		const { state } = keysOf(pasted(`a${THUMB}${ACUTE}b`));
		expect(state).toEqual(at(`a${THUMB}${ACUTE}b`, 4));

		const back = keysOf([LEFT, LEFT], state).state;
		expect(back.cursor).toBe(2);
		expect(keysOf([BACKSPACE], back).state).toEqual(
			at(`a${ACUTE}b`, 1),
		);
		expect(keysOf([RIGHT, BACKSPACE], back).state).toEqual(
			at(`a${THUMB}b`, 2),
		);
	});

	test('answers the edit it was handed for a key that changes nothing', () => {
		const start = at('ab', 0);
		expect(keysOf([LEFT, BACKSPACE, HOME], start).state).toBe(start);
		const end = textEditOf('ab');
		expect(keysOf([RIGHT, END], end).state).toBe(end);
	});

	test('submits the value once on enter and leaves the rest of the burst unread', () => {
		const { state, stopped, onSubmit, onCancel } = keysOf([
			...pasted('hi'),
			ENTER,
			{ text: '!' },
		]);
		expect(onSubmit.mock.calls).toEqual([['hi']]);
		expect(onCancel).not.toHaveBeenCalled();
		expect(stopped).toBe(true);
		expect(state).toEqual(at('hi', 2));
	});

	test('cancels on esc, typed into or not', () => {
		for (const presses of [[ESC], [...pasted('hi'), ESC]]) {
			const { stopped, onSubmit, onCancel } = keysOf(presses);
			expect(onCancel).toHaveBeenCalledTimes(1);
			expect(onSubmit).not.toHaveBeenCalled();
			expect(stopped).toBe(true);
		}
	});

	test('with no onCancel, clears its value on esc and lists no esc once empty', () => {
		const table = textInputKeys({ onSubmit: () => {} });

		const listed = (edit: TextEdit) =>
			table(edit).flatMap(({ keys }) => keys);

		expect(listed(textEditOf(''))).not.toContain('esc');
		expect(listed(textEditOf('hi'))).toContain('esc');
		const { state, stopped } = dispatchKeys(table, textEditOf('hi'), [
			ESC,
			ESC,
		]);
		expect(state).toEqual(at('', 0));
		expect(stopped).toBe(false);
	});

	test('names every key it takes, and on its hint line the ones a reader needs', () => {
		const table = textInputKeys({
			onSubmit: () => {},
			onCancel: () => {},
		});
		const bindings = table(textEditOf('hi'));
		expect(bindings.flatMap(({ keys }) => keys).toSorted()).toEqual(
			[
				'typed',
				'left',
				'right',
				'backspace',
				'home',
				'end',
				'enter',
				'esc',
			].toSorted(),
		);
		expect(hintsOf(bindings)).toEqual([
			['type', 'writes'],
			['←→', 'move'],
			['enter', 'submits'],
			['esc', 'cancels'],
		]);
	});

	test('draws what a screen types through useTextInput, and ends on enter', async () => {
		const { result, screen } = await drive(
			open((stdin, stdout) =>
				presentView({
					io: { stdin, stdout, stderr: stdout },
					refusal: 'needs a terminal',
					view: () => Promise.resolve(Field),
					props: (exit: Exit<string>) => ({
						onEnd: value => exit.done(value),
					}),
				}),
			),
			[
				shown('name ac | at 2', '\u001b[D'),
				shown('at 1', `b${THUMB}`),
				shown(`name ab${THUMB}c| at 3`, '\r'),
			],
		);
		expect(result).toBe(`ab${THUMB}c`);
		expect(screen).toContain(`name ab${THUMB}c| at 3`);
	});
});

describe('a text input scrolls to its cursor', () => {
	test('keeps the cursor in a row of exactly its width: at the end, at the start and mid', () => {
		const clusters = Array.from(FORTY);
		for (const cursor of [40, 0, 20, 1, 39]) {
			const edit = at(FORTY, cursor);
			const slice = sliceWithin(edit, WIDTH);
			const row = rowOf(
				<TextInput
					edit={edit}
					width={WIDTH}
				/>,
			);
			expect(row).toBe(slice.before + slice.at + slice.after);
			expect(Bun.stringWidth(row)).toBe(WIDTH);
			expect(slice.at).toBe(clusters[cursor] ?? ' ');
			expect(slice.before).toBe(
				FORTY.slice(cursor - slice.before.length, cursor),
			);
		}
		expect(sliceWithin(at(FORTY, 40), WIDTH).before).toBe('56789ABCD');
		expect(sliceWithin(at(FORTY, 0), WIDTH).after).toBe('bcdefghij');
		expect(sliceWithin(at(FORTY, 20), WIDTH)).toEqual({
			before: 'qrst',
			at: 'u',
			after: 'vwxyz',
		});
	});

	test('moves its slice with each key, the row never wider than its width', () => {
		const table = textInputKeys({ onSubmit: () => {} });
		let edit = textEditOf(`${FORTY}${THUMB}${ACUTE}`);
		for (const press of [
			...Array.from({ length: 42 }, () => LEFT),
			...Array.from({ length: 42 }, () => RIGHT),
		]) {
			edit = dispatchKeys(table, edit, [press]).state;
			const { before, at: cursor, after } = sliceWithin(edit, WIDTH);
			const row = rowOf(
				<TextInput
					edit={edit}
					width={WIDTH}
				/>,
			);
			expect(row).toBe(before + cursor + after);
			expect(Bun.stringWidth(row)).toBeLessThanOrEqual(WIDTH);
			expect(Bun.stringWidth(cursor)).toBeGreaterThan(0);
		}
	});

	test('draws one mask character a cluster and never the value', () => {
		const row = rowOf(
			<TextInput
				edit={at(`s3${THUMB}cret`, 3)}
				width={WIDTH}
				mask='*'
			/>,
		);
		expect(row).toBe('*******');
		const long = rowOf(
			<TextInput
				edit={textEditOf(FORTY)}
				width={WIDTH}
				mask='*'
			/>,
		);
		expect(long).toBe('********* ');
	});

	test('draws its placeholder while empty, cut to its width', () => {
		const empty = (placeholder?: string) =>
			rowOf(
				<TextInput
					edit={textEditOf('')}
					width={WIDTH}
					placeholder={placeholder}
				/>,
			);

		expect(empty('name')).toBe('name');
		expect(empty('your full name here')).toBe('your full ');
		expect(empty()).toBe(' ');
		expect(
			rowOf(
				<TextInput
					edit={textEditOf('a')}
					width={WIDTH}
					placeholder='name'
				/>,
			),
		).toBe('a ');
	});
});
