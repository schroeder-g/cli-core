import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { once } from 'es-toolkit/function';
import { Box, renderToString } from 'ink';
import type { ReactNode } from 'react';

import { Byline } from '../atoms/Byline.tsx';
import { Divider } from '../atoms/Divider.tsx';
import { ListItem } from '../atoms/ListItem.tsx';
import { ProgressBar } from '../atoms/ProgressBar.tsx';
import { ThemeScope } from '../theme.tsx';
import { drawings } from './theme-scenes.tsx';

/** A terminal wider than any row drawn here. */
const COLUMNS = 80;

const DIM = '\u001b[2m';

const DIM_OFF = '\u001b[22m';

const GREEN = '\u001b[32m';

const CYAN = '\u001b[36m';

const COLOR_OFF = '\u001b[39m';

/** The atoms as a terminal with colours shows them, drawn once. */
const coloured = once(() => drawings().drawing);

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
	const bar = (ratio: number, width = 10) =>
		linesOf(
			<ProgressBar
				ratio={ratio}
				width={width}
			/>,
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

	test('fills whole cells of its ratio, and is cut by a narrow terminal', () => {
		// 0.29 * 100 is 28.999999999999996 in floating point.
		expect(
			linesOf(
				<ProgressBar
					ratio={0.29}
					width={100}
				/>,
				120,
			),
		).toEqual(filled(29, 100));
		expect(
			linesOf(
				<ProgressBar
					ratio={1}
					width={30}
				/>,
				12,
			),
		).toEqual([`${'█'.repeat(11)}…`]);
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
		expect(linesOf(item({ pointed: true }))).toEqual(['▸ api']);
		expect(linesOf(item({ selected: true }))).toEqual(['  ✓ api']);
		// A list that selects keeps the mark's cells either way.
		expect(linesOf(item({ selected: false }))).toEqual(['    api']);
		expect(linesOf(item({ disabled: true }))).toEqual(['  api']);
		expect(linesOf(item({ description: 'the server' }))).toEqual([
			'  api  the server',
		]);
		expect(linesOf(item({ pointed: true, selected: true }))).toEqual([
			'▸ ✓ api',
		]);

		const drawn = coloured();
		expect(drawn['item pointed']).toBe(`${CYAN}▸ api${COLOR_OFF}`);
		expect(drawn['item selected']).toBe(`  ${GREEN}✓${COLOR_OFF} api`);
		expect(drawn['item disabled']).toBe(`${DIM}  api${DIM_OFF}`);
		expect(drawn['item described']).toBe(
			`  api${DIM}  the server${DIM_OFF}`,
		);
		expect(drawn['item pointed and selected']).toStartWith(
			`${CYAN}▸ ${GREEN}✓`,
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
					<ThemeScope theme={{ pointer: { glyph: '->' } }}>
						{item({ pointed: true })}
						{item()}
					</ThemeScope>
				</Box>,
			),
		).toEqual(['-> api', '   api']);
	});
});
