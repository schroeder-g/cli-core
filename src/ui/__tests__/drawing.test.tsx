import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { once } from 'es-toolkit/function';
import { Box, renderToString, Text } from 'ink';
import type { ReactNode } from 'react';

import { Byline } from '../atoms/Byline.tsx';
import { Divider } from '../atoms/Divider.tsx';
import { ListItem } from '../atoms/ListItem.tsx';
import { ProgressBar } from '../atoms/ProgressBar.tsx';
import { ThemeScope } from '../theme.tsx';
import type { SCENES } from './drawing-scenes.tsx';
import { inColor } from './in-color.tsx';

/** A terminal wider than any row drawn here. */
const COLUMNS = 80;

const BOLD = '\u001b[1m';

const DIM = '\u001b[2m';

const DIM_OFF = '\u001b[22m';

const GREEN = '\u001b[32m';

const CYAN = '\u001b[36m';

const COLOR_OFF = '\u001b[39m';

/** The atoms as a terminal with colours shows them, drawn once. */
const coloured = once(
	() =>
		inColor(Bun.resolveSync('./drawing-scenes.tsx', import.meta.dir))
			.drawing as Record<keyof typeof SCENES.drawing, string>,
);

const linesOf = (node: ReactNode, columns = COLUMNS): string[] =>
	stripVTControlCharacters(renderToString(node, { columns })).split(
		'\n',
	);

describe('Divider', () => {
	const divider = (width: number, title?: string, char?: string) => (
		<Divider
			width={width}
			{...(title === undefined ? {} : { title })}
			{...(char === undefined ? {} : { char })}
		/>
	);

	test('a divider fills its width around its title', () => {
		// 20 - 7 leaves 13: the odd cell goes to the right.
		expect(linesOf(divider(20, 'Title'))).toEqual([
			`${'─'.repeat(6)} Title ${'─'.repeat(7)}`,
		]);
		expect(linesOf(divider(20, 'x'.repeat(30)))).toEqual([
			`${'x'.repeat(19)}…`,
		]);
		expect(linesOf(divider(20, 'x'.repeat(19)))).toEqual([
			`${'x'.repeat(19)}─`,
		]);
		expect(linesOf(divider(20))).toEqual(['─'.repeat(20)]);
		expect(linesOf(divider(6, undefined, '='))).toEqual(['======']);
	});

	test('measures a wide title and a wide line by the cells they take', () => {
		// Three cells of title, fifteen left: seven, then eight.
		expect(linesOf(divider(20, 'e\u0301界'))).toEqual([
			`${'─'.repeat(7)} e\u0301界 ${'─'.repeat(8)}`,
		]);
		expect(linesOf(divider(9, 'ab', '界'))).toEqual(['界 ab 界']);
		// The odd cell is a blank, which Ink trims off a line's end.
		expect(linesOf(divider(9, undefined, '界'))).toEqual([
			'界'.repeat(4),
		]);
		// A wide character that does not fit leaves a cell for the line.
		expect(linesOf(divider(20, '界'.repeat(15)))).toEqual([
			`${'界'.repeat(9)}…─`,
		]);
	});

	test('draws nothing in no width', () => {
		expect(linesOf(divider(0, 'Title'))).toEqual(['']);
		expect(linesOf(divider(-3))).toEqual(['']);
	});
});

describe('ProgressBar', () => {
	const bar = (ratio: number, width = 10, columns = COLUMNS) =>
		linesOf(
			<ProgressBar
				ratio={ratio}
				width={width}
			/>,
			columns,
		);

	const filled = (cells: number, width = 10) => [
		'█'.repeat(cells) + '░'.repeat(width - cells),
	];

	test('a progress bar fills its ratio', () => {
		expect(bar(0)).toEqual(filled(0));
		expect(bar(0.5)).toEqual(filled(5));
		expect(bar(1)).toEqual(filled(10));
		expect(bar(-1)).toEqual(filled(0));
		expect(bar(2)).toEqual(filled(10));
		expect(bar(0.99)).toEqual(filled(9));
		expect(bar(Number.NaN)).toEqual(filled(0));
	});

	test('fills 29 cells of 100 for 0.29, short of it in floating point', () => {
		expect(bar(0.29, 100, 120)).toEqual(filled(29, 100));
	});

	test('is cut with … where its terminal is narrower, alone or in a row', () => {
		const cut = [`${'█'.repeat(11)}…`];
		expect(bar(1, 30, 12)).toEqual(cut);
		expect(
			linesOf(
				<Box>
					<ProgressBar
						ratio={1}
						width={30}
					/>
				</Box>,
				12,
			),
		).toEqual(cut);
	});
});

describe('Byline', () => {
	const parts = ['three', 'parts', 'here'];

	test('a byline joins its parts on one row', () => {
		expect(linesOf(<Byline parts={parts} />)).toEqual([
			'three · parts · here',
		]);
		expect(
			linesOf(
				<Byline
					parts={parts}
					width={12}
				/>,
			),
		).toEqual(['three · par…']);
		expect(linesOf(<Byline parts={parts} />, 12)).toEqual([
			'three · par…',
		]);
		expect(
			linesOf(
				<ThemeScope theme={{ separator: ' | ' }}>
					<Byline parts={parts} />
				</ThemeScope>,
			),
		).toEqual(['three | parts | here']);
		expect(coloured().byline).toBe(`${DIM}one · two${DIM_OFF}`);
	});
});

describe('ListItem', () => {
	const item = (
		props: Partial<Parameters<typeof ListItem>[0]> = {},
	) => (
		<ListItem
			label='api'
			{...props}
		/>
	);

	test('a list item shows its state', () => {
		expect(linesOf(item())).toEqual(['  api']);
		// A list that selects keeps the mark's cells either way.
		expect(linesOf(item({ selected: false }))).toEqual(['    api']);
		expect(linesOf(item({ pointed: true, selected: true }))).toEqual([
			'▸ ✓ api',
		]);

		const drawn = coloured();
		expect(drawn['item pointed']).toBe(
			`${BOLD}${CYAN}▸ api${COLOR_OFF}${DIM_OFF}`,
		);
		expect(drawn['item selected']).toBe(`  ${GREEN}✓${COLOR_OFF} api`);
		expect(drawn['item disabled']).toBe(`${DIM}  api${DIM_OFF}`);
		expect(drawn['item described']).toBe(
			`  api${DIM}  the server${DIM_OFF}`,
		);
		expect(drawn['item pointed and selected']).toStartWith(
			`${BOLD}${CYAN}▸ ${GREEN}✓`,
		);
	});

	test('is one row, cut at its width, under any theme glyphs', () => {
		const long = item({
			pointed: true,
			selected: true,
			description: 'a description far past the width',
			width: 14,
		});
		expect(linesOf(long)).toEqual(['▸ ✓ api  a de…']);
		expect(
			linesOf(
				<Box flexDirection='column'>
					<ThemeScope
						theme={{
							pointer: { glyph: '->' },
							looks: { done: { glyph: 'ok' } },
						}}
					>
						{item({ pointed: true, selected: true })}
						{item({ selected: false })}
					</ThemeScope>
				</Box>,
			),
		).toEqual(['-> ok api', '      api']);
	});
});

describe('a drawing atom', () => {
	const atoms = (width: number): readonly ReactNode[] => [
		<Divider
			key='divider'
			width={width}
		/>,
		<ProgressBar
			key='bar'
			ratio={0.5}
			width={width}
		/>,
		<Byline
			key='byline'
			parts={['abcdefghij', 'klmnopqrst']}
			width={width}
		/>,
		<ListItem
			key='item'
			label='abcdefghijklmnopqrst'
			width={width}
		/>,
	];

	const whole = [
		'─'.repeat(20),
		'█'.repeat(10) + '░'.repeat(10),
		'abcdefghij · klmnop…',
		'  abcdefghijklmnopq…',
	];

	test('holds its width beside a sibling on a tight row', () => {
		for (const [at, atom] of atoms(20).entries()) {
			const [first] = linesOf(
				<Box>
					<Text>{'a long label beside it, past the row'}</Text>
					{atom}
				</Box>,
				40,
			);
			expect(first).toEndWith(whole[at] ?? '');
		}
	});

	test('keeps its row in a column too short for what it holds', () => {
		for (const width of [undefined, 20]) {
			const item = (label: string) => (
				<ListItem
					label={label}
					{...(width === undefined ? {} : { width })}
				/>
			);

			expect(
				linesOf(
					<Box
						flexDirection='column'
						height={3}
					>
						{item('one')}
						{item('two')}
						{item('three')}
						{item('four')}
						{item('five')}
					</Box>,
				),
			).toEqual(['  one', '  two', '  three']);
		}
		for (const [at, atom] of atoms(20).entries())
			expect(
				linesOf(
					<Box
						flexDirection='column'
						height={2}
					>
						<Text>head</Text>
						{atom}
						<Text>foot</Text>
						<Text>end</Text>
					</Box>,
				),
			).toContain(whole[at] ?? '');
	});

	test('draws nothing in a width that is negative or no number', () => {
		for (const width of [-3, Number.NaN, Number.POSITIVE_INFINITY])
			for (const atom of atoms(width))
				expect(linesOf(atom)).toEqual(['']);
		expect(
			linesOf(
				<Byline
					parts={['abcdefghij']}
					width={7.5}
				/>,
			),
		).toEqual(['abcdef…']);
	});

	test('keeps one row for text with a newline or a tab', () => {
		expect(
			linesOf(
				<ListItem
					label={'a\nb'}
					description={'c\td'}
				/>,
			),
		).toEqual(['  a\\x0ab  c\\x09d']);
		expect(linesOf(<Byline parts={['a\nb']} />)).toEqual(['a\\x0ab']);
		expect(
			linesOf(
				<Divider
					width={20}
					title={'a\tb'}
				/>,
			),
		).toEqual([`${'─'.repeat(6)} a\\x09b ${'─'.repeat(6)}`]);
	});

	test('takes an empty title or part as none', () => {
		expect(
			linesOf(
				<Divider
					width={6}
					title=''
				/>,
			),
		).toEqual(['──────']);
		expect(linesOf(<Byline parts={['a', '', 'c']} />)).toEqual([
			'a · c',
		]);
		expect(
			linesOf(
				<Box flexDirection='column'>
					<Byline parts={[]} />
					<Text>end</Text>
				</Box>,
			),
		).toEqual(['', 'end']);
	});
});
