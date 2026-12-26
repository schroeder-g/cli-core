import { describe, expect, mock, test } from 'bun:test';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { Box, renderToString, Text } from 'ink';
import type { Key } from 'ink';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { textInputKeys, useTextInput } from '../hooks/useTextInput.ts';
import {
	dispatchKeys,
	hintsOf,
	hintsWithin,
	keyPressesOf,
} from '../keys.ts';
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

/** Two flags, each a cluster of two regional indicators. */
const FRANCE = '🇫🇷';

const GERMANY = '🇩🇪';

/** A woman, a joiner and a laptop: one cluster of three code points. */
const CODER = '👩\u200d💻';

const GIRL = '👧';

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

/**
 * A program that prints, as JSON, text inputs drawn where Ink writes
 * styles: a cursor mid-value, a placeholder, and both with no cursor.
 * Ink fixes whether it styles when it loads, and writes none in a test.
 */
const STYLED = `
import { renderToString } from 'ink';
import { createElement } from 'react';
import { TextInput } from ${JSON.stringify(join(import.meta.dir, '../molecules/TextInput.tsx'))};
const draw = props =>
	renderToString(createElement(TextInput, props), { columns: 20 });
const typed = { edit: { value: 'abc', cursor: 1 }, width: 5 };
const empty = { edit: { value: '', cursor: 0 }, width: 5, placeholder: 'name' };
console.log(JSON.stringify({
	typed: draw(typed),
	empty: draw(empty),
	idle: draw({ ...typed, typing: false }),
	'idle and empty': draw({ ...empty, typing: false }),
}));
`;

/** A run written at once, as the presses a key table is handed. */
const pasted = (run: string): KeyPress[] => keyPressesOf(run, PLAIN);

const at = (value: string, cursor: number): TextEdit => ({
	value,
	cursor,
});

/** The row a text input draws, up to a `|` after it. */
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

const present = <P extends object>(
	view: (props: P) => ReactNode,
	props: (exit: Exit<string>) => P,
) =>
	open((stdin, stdout) =>
		presentView({
			io: { stdin, stdout, stderr: stdout },
			refusal: 'needs a terminal',
			view: () => Promise.resolve(view),
			props,
		}),
	);

interface FieldProps {
	readonly onEnd: (value: string) => void;
}

/** A named field that ends on what it submits, or on `cancelled`. */
function Field({ onEnd }: FieldProps): ReactNode {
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

/**
 * A field that clears itself on each submit and ends on the second,
 * with everything it sent.
 */
function Sender({ onEnd }: FieldProps): ReactNode {
	const sent = useRef<string[]>([]);
	const [count, setCount] = useState(0);
	const [edit, setEdit] = useTextInput({
		onSubmit: value => {
			sent.current.push(value);
			setCount(sent.current.length);
			setEdit(textEditOf(''));
			if (sent.current.length === 2) onEnd(sent.current.join(','));
		},
	});
	return (
		<Box>
			<TextInput
				edit={edit}
				width={WIDTH}
			/>
			<Text>{`| sent ${count}`}</Text>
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

	test('keeps a run typed a code point at a time together where one joins the cluster after it', () => {
		const [first = '', second = ''] = Array.from(FRANCE);
		const joined = typed(at(GERMANY, 0), first);
		expect(joined).toEqual({
			value: first + GERMANY,
			cursor: 0,
			inside: first.length,
		});
		expect(typed(joined, second)).toEqual(at(FRANCE + GERMANY, 1));
		expect(Array.from(CODER).reduce(typed, at(GIRL, 0))).toEqual(
			at(CODER + GIRL, 1),
		);
		expect(typed(at(GERMANY, 0), FRANCE)).toEqual(
			at(FRANCE + GERMANY, 1),
		);
	});

	test('counts the clusters a fresh segmenter does, whatever is typed a code point at a time and wherever', () => {
		const fresh = new Intl.Segmenter(undefined, {
			granularity: 'grapheme',
		});

		const counted = (value: string) =>
			Array.from(fresh.segment(value)).length;

		const runs = [FRANCE, CODER, THUMB, ACUTE, 'x', '\u200d', '🇪'];
		const held = `${GERMANY}🇪${GIRL}${ACUTE}\u200d${THUMB}क्ष`;
		for (const run of runs)
			for (const cursor of [0, 1, 2, 3, 4, 5, 6, 7]) {
				const done = Array.from(run).reduce(typed, at(held, cursor));
				expect(movedTo(done, Infinity).cursor).toBe(
					counted(done.value),
				);
				expect(done.value).toHaveLength(held.length + run.length);
				expect(done.value).toContain(run);
			}
	});

	test('erases what was typed into a cluster, and moves off it by whole clusters', () => {
		const [first = ''] = Array.from(FRANCE);
		const joined = typed(at(`a${GERMANY}`, 1), first);
		expect(erased(joined)).toEqual(at(`a${GERMANY}`, 1));
		expect(movedBy(joined, -1)).toEqual(at(joined.value, 0));
		expect(movedBy(joined, 1)).toEqual(at(joined.value, 2));
		expect(movedTo(joined, 1)).toEqual(at(joined.value, 1));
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
		const wide = THUMB.repeat(8);
		for (const cursor of [0, 3, 7, 8]) {
			const slice = sliceWithin(at(wide, cursor), WIDTH);
			const row = slice.before + slice.at + slice.after;
			expect(Bun.stringWidth(row)).toBe(WIDTH);
			expect(slice.at).toBe(cursor === 8 ? ' ' : THUMB);
		}
		expect(sliceWithin(at(wide, 0), WIDTH)).toEqual({
			before: '',
			at: THUMB,
			after: `${THUMB.repeat(3)} …`,
		});
	});

	test('marks an edge that cuts the value with …, a wide cluster it cuts a space', () => {
		expect(sliceWithin(at(`a${THUMB}bcdefghijk`, 3), 5)).toEqual({
			before: '…b',
			at: 'c',
			after: 'd…',
		});
		expect(sliceWithin(at(`a${THUMB}bcd`, 3), 4)).toEqual({
			before: '…b',
			at: 'c',
			after: 'd',
		});
		expect(sliceWithin(at(THUMB, 0), 1)).toEqual({
			before: '',
			at: ' ',
			after: '',
		});
	});

	test('never marks the cursor, however narrow', () => {
		expect(sliceWithin(at(FORTY, 20), 1)).toEqual({
			before: '',
			at: 'u',
			after: '',
		});
		expect(sliceWithin(at(FORTY, 20), 2)).toEqual({
			before: '',
			at: 'u',
			after: '…',
		});
	});

	test('draws a cluster of no width, a newline or a tab among them, as one space', () => {
		expect(sliceWithin(at('a\nb\tc\u200b', 1), WIDTH)).toEqual({
			before: 'a',
			at: ' ',
			after: 'b c ',
		});
	});

	test('is empty in no cells', () => {
		for (const width of [0, -3, Number.NaN])
			expect(sliceWithin(textEditOf('abc'), width)).toEqual({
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

	test('puts a pasted run in whole before a cluster it would join', () => {
		expect(keysOf(pasted(FRANCE), at(GERMANY, 0)).state).toEqual(
			at(FRANCE + GERMANY, 1),
		);
		expect(keysOf(pasted(CODER), at(`a${GIRL}`, 1)).state).toEqual(
			at(`a${CODER}${GIRL}`, 2),
		);
		expect(
			keysOf(pasted(`${FRANCE}x${CODER}`), at(GERMANY + GIRL, 1)).state,
		).toEqual(at(`${GERMANY}${FRANCE}x${CODER}${GIRL}`, 4));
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

	test('names every key it takes, and on its hint line the ones a reader needs, enter and esc however narrow', () => {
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
		expect(hintsWithin(bindings, 30)).toEqual([
			['enter', 'submits'],
			['esc', 'cancels'],
		]);
		expect(
			hintsWithin(
				textInputKeys({ onSubmit: () => {} })(textEditOf('hi')),
				20,
			),
		).toContainEqual(['esc', 'clears']);
	});

	test('draws what a screen types through useTextInput, and ends on enter', async () => {
		const { result, screen } = await drive(
			present(Field, exit => ({ onEnd: value => exit.done(value) })),
			[
				shown('| at 2', '\u001b[D'),
				shown('| at 1', `b${THUMB}`),
				shown('| at 3', '\r'),
			],
		);
		expect(result).toBe(`ab${THUMB}c`);
		expect(screen).toContain('name ac        | at 2');
		expect(screen).toContain(`name ab${THUMB}c`);
	});

	test('keeps an edit its owner sets on submit, where text and enter come in one write', async () => {
		const { result } = await drive(
			present(Sender, exit => ({ onEnd: value => exit.done(value) })),
			[shown('| sent 0', 'hi\r'), shown('| sent 1', 'yo\r')],
		);
		expect(result).toBe('hi,yo');
	});

	test('cancels through useTextInput on esc', async () => {
		const { result } = await drive(
			present(Field, exit => ({ onEnd: value => exit.done(value) })),
			[shown('| at 2', 'x\u001b')],
		);
		expect(result).toBe('cancelled');
	});
});

describe('a text input scrolls to its cursor', () => {
	test('keeps the cursor in a row of exactly its width: at the end, at the start and mid', () => {
		const rows: readonly (readonly [number, string, string, string])[] =
			[
				[40, '…6789ABCD', ' ', ''],
				[0, '', 'a', 'bcdefghi…'],
				[20, '…rst', 'u', 'vwxy…'],
				[1, 'a', 'b', 'cdefghi…'],
				[39, '…56789ABC', 'D', ''],
			];
		for (const [cursor, before, under, after] of rows) {
			const edit = at(FORTY, cursor);
			expect(sliceWithin(edit, WIDTH)).toEqual({
				before,
				at: under,
				after,
			});
			const row = rowOf(
				<TextInput
					edit={edit}
					width={WIDTH}
				/>,
			);
			expect(row).toBe(before + under + after);
			expect(Bun.stringWidth(row)).toBe(WIDTH);
		}
	});

	test('follows each ← and → with the cluster under its cursor, the row its width', () => {
		const table = textInputKeys({ onSubmit: () => {} });
		const clusters = [...Array.from(FORTY), THUMB, ACUTE];
		const presses = [
			...Array.from({ length: 42 }, (): [KeyPress, number] => [
				LEFT,
				-1,
			]),
			...Array.from({ length: 42 }, (): [KeyPress, number] => [
				RIGHT,
				1,
			]),
		];
		let edit = textEditOf(clusters.join(''));
		let expected = clusters.length;
		for (const [press, step] of presses) {
			edit = dispatchKeys(table, edit, [press]).state;
			expected += step;
			const { before, at: under, after } = sliceWithin(edit, WIDTH);
			expect(under).toBe(clusters[expected] ?? ' ');
			const row = rowOf(
				<TextInput
					edit={edit}
					width={WIDTH}
				/>,
			);
			expect(row).toBe(before + under + after);
			expect(Bun.stringWidth(row)).toBe(WIDTH);
		}
		expect(expected).toBe(clusters.length);
	});

	test('holds its width where the value is shorter, so what follows it stays put', () => {
		for (const edit of [
			textEditOf(''),
			at('abc', 1),
			textEditOf('abc'),
		])
			expect(
				Bun.stringWidth(
					rowOf(
						<TextInput
							edit={edit}
							width={WIDTH}
						/>,
					),
				),
			).toBe(WIDTH);
	});

	test('draws a value that holds a newline or a tab on one row of its width', () => {
		expect(
			rowOf(
				<TextInput
					edit={at('a\nb\tc', 1)}
					width={WIDTH}
				/>,
			),
		).toBe('a b c     ');
	});

	test('draws one mask character a cluster and never the value', () => {
		const row = rowOf(
			<TextInput
				edit={at(`s3${THUMB}cret`, 3)}
				width={WIDTH}
				mask='*'
			/>,
		);
		expect(row).toBe('*******   ');
		const long = rowOf(
			<TextInput
				edit={textEditOf(FORTY)}
				width={WIDTH}
				mask='*'
			/>,
		);
		expect(long).toBe('…******** ');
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

		expect(empty('name')).toBe('name      ');
		expect(empty('your full name here')).toBe('your full…');
		expect(empty()).toBe(' '.repeat(WIDTH));
		expect(
			rowOf(
				<TextInput
					edit={textEditOf('a')}
					width={WIDTH}
					placeholder='name'
				/>,
			),
		).toBe('a         ');
	});

	test('draws its cursor inverse and its placeholder dim, and neither cursor while idle', () => {
		const { stdout, stderr, exitCode } = Bun.spawnSync(
			['bun', '-e', STYLED],
			{ env: { PATH: process.env.PATH, FORCE_COLOR: '3' } },
		);
		expect(stderr.toString()).toBe('');
		expect(exitCode).toBe(0);
		expect(JSON.parse(stdout.toString())).toEqual({
			typed: 'a\u001b[7mb\u001b[27mc',
			empty: '\u001b[7mn\u001b[27m\u001b[2mame\u001b[22m',
			idle: 'abc',
			'idle and empty': '\u001b[2mname\u001b[22m',
		});
	});
});
