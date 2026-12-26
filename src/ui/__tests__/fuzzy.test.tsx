import { describe, expect, test } from 'bun:test';

import { renderToString } from 'ink';

import { matching, shown } from '../../testing/index.ts';
import { fuzzyKept, fuzzyMatch } from '../fuzzy.ts';
import { FuzzyPicker } from '../FuzzyPicker.tsx';
import {
	colored,
	lastFrame,
	picking,
	ranked,
	ROWS,
	TITLE,
} from './fuzzy-scenes.tsx';

const ENTER = '\r';

const ESCAPE = '\u001b';

const DOWN = '\u001b[B';

/** A column count narrower than every row of `ROWS` and its hints. */
const NARROW = 12;

/** Underlined in magenta, the accent of the scene's theme. */
const mark = (text: string): string =>
	`\u001b[4m\u001b[35m${text}\u001b[39m\u001b[24m`;

const nothing = (): undefined => undefined;

describe('fuzzyMatch', () => {
	test('matches a text holding the query’s characters in order, and says where', () => {
		expect(fuzzyMatch('gco', 'git checkout')?.at).toEqual([0, 4, 9]);
		expect(fuzzyMatch('gco', 'cog')).toBeUndefined();
		expect(fuzzyMatch('gitx', 'git')).toBeUndefined();
	});

	test('matches whatever the case of either', () => {
		expect(fuzzyMatch('GCO', 'git checkout')).toEqual(
			fuzzyMatch('gco', 'git checkout'),
		);
		expect(fuzzyMatch('gco', 'Git CheckOut')?.at).toEqual([0, 4, 9]);
	});

	test('an empty query matches every text with one score and no position', () => {
		const scores = ['', 'a', 'git checkout'].map(text =>
			fuzzyMatch('', text),
		);
		expect(scores).toEqual([
			{ score: 0, at: [] },
			{ score: 0, at: [] },
			{ score: 0, at: [] },
		]);
	});

	test('scores a prefix above a match further in, and characters together above characters apart', () => {
		const score = (query: string, text: string): number =>
			fuzzyMatch(query, text)?.score ?? Number.NaN;

		expect(score('st', 'status')).toBeGreaterThan(score('st', 'list'));
		expect(score('st', 'list')).toBeGreaterThan(score('st', 'reset'));
		expect(score('st', 'list')).toBeGreaterThan(score('st', 's t'));
		expect(score('st', 'reset')).toBeGreaterThan(score('st', 'resent'));
		expect(score('st', 'list')).toBe(score('st', 'last'));
	});

	test('scores a character that opens a word above one inside it, and one that opens the text above both', () => {
		const score = (query: string, text: string): number =>
			fuzzyMatch(query, text)?.score ?? Number.NaN;

		expect(score('gc', 'git commit')).toBeGreaterThan(
			score('gc', 'gitxcommit'),
		);
		expect(score('s', 'status')).toBeGreaterThan(
			score('s', 'a status'),
		);
		expect(score('s', 'a status')).toBeGreaterThan(score('s', 'as'));
	});

	test('scores a text equal to the query above one the query opens', () => {
		expect(fuzzyMatch('test', 'test')?.score).toBeGreaterThan(
			fuzzyMatch('test', 'test-e2e')?.score ?? Number.NaN,
		);
		const rows = ['test-e2e', 'test'].map(word => ({
			word,
			cells: [word],
		}));
		expect(fuzzyKept(rows)('test').order).toEqual(['test', 'test-e2e']);
	});

	test('sets case aside as a search of the whole text does, a final sigma too', () => {
		expect(fuzzyMatch('οδος', 'ΟΔΟΣ')?.at).toEqual([0, 1, 2, 3]);
	});

	test('takes the alignment that scores best, not the first it meets', () => {
		expect(fuzzyMatch('st', 'sort status')?.at).toEqual([5, 6]);
	});

	test('counts a position in the text’s own characters, a pair of surrogates as one match', () => {
		expect(fuzzyMatch('b', '😀b')?.at).toEqual([2]);
		expect(fuzzyMatch('😀b', 'a😀b')?.at).toEqual([1, 3]);
	});
});

describe('a fuzzy picker ranks its matches', () => {
	test('keeps the rows holding the query in order, best first, equal scores in their given order', () => {
		const kept = fuzzyKept(ROWS)('st');
		expect(kept.order).toEqual(['status', 'last', 'list', 'reset']);
		expect(kept.marks?.get('reset')).toEqual([2, 4]);
		expect(fuzzyKept(ROWS)('').order).toEqual(
			ROWS.map(({ word }) => word),
		);
	});

	test('matches a row’s first cell as it is drawn, and the word of a row with no cell', () => {
		const kept = fuzzyKept([
			{ word: 'hidden', cells: ['a\u200bst', 'status'] },
			{ word: 'status', cells: [] },
			{ word: 'other', cells: ['other', 'status'] },
		])('st');
		expect(kept.order).toEqual(['status', 'hidden']);
		expect(kept.marks?.get('hidden')).toEqual([9, 10]);
	});

	test('draws the rows in that order under the query, and enter picks the best', async () => {
		const { result, screen } = await picking([
			shown('commit', 'ST'),
			ranked('ST', 'status', ENTER),
		]);
		expect(result).toBe('status');
		const frame = lastFrame(screen);
		expect(frame).toMatch(
			/▸ status[^]*\n {2}last[^]*\n {2}list[^]*\n {2}reset/,
		);
		expect(frame).not.toContain('record what changed');
	});

	test('moves over the query’s own rows when the query, ↓↓ and enter come in one read', async () => {
		const { result } = await picking([
			shown('commit', `st${DOWN}${DOWN}${ENTER}`),
		]);
		expect(result).toBe('list');
	});

	test('draws a query’s own rows in the first frame it draws the query in', () => {
		const first = renderToString(
			<FuzzyPicker
				title={TITLE}
				rows={ROWS}
				initial='st'
				onPick={nothing}
				onCancel={nothing}
			/>,
			{ columns: 80 },
		);
		expect(first).toContain('▸ status  what changed\n  last');
		expect(first).not.toContain('record what changed');
	});

	test('judges by the program’s own keptBy where it gives one', async () => {
		const { result } = await picking(
			[
				shown('commit', 'st'),
				matching(/query st[^]*▸ commit/, ENTER, lastFrame),
			],
			{ keptBy: () => ({ words: new Set(['commit']) }) },
		);
		expect(result).toBe('commit');
	});

	test('draws the matched characters underlined in the theme’s accent, wherever the first cell stands in its column', () => {
		const lines = colored('ranked');
		expect(lines).toContain(
			`     la${mark('st')}  show the last commit`,
		);
		expect(lines).toContain(`     li${mark('st')}  every branch`);
		expect(lines).toContain(
			`    re${mark('s')}e${mark('t')}  move the branch`,
		);
		// The pointed row takes its own colour back after the mark.
		expect(lines).toContain(
			'\u001b[1m\u001b[36m▸  \u001b[4m\u001b[35mst\u001b[24m\u001b[36matus  what changed\u001b[39m\u001b[22m',
		);
		expect(lines).toContain('\u001b[2m  command  about\u001b[22m');
	});

	test('keeps the marks shown before under a query its judge stands aside from', () => {
		const lines = colored('aside');
		expect(lines).toContain('\u001b[33mstood aside\u001b[39m');
		expect(lines).toContain(
			`  la${mark('st')}     show the last commit`,
		);
	});

	test('draws no mark on the rows shown before while a query’s answer is still to come', () => {
		const lines = colored('pending');
		expect(lines).toContain('  last     show the last commit');
		expect(lines).toContain('  reset    move the branch');
	});

	test('draws no mark before a row’s first cell or past it', () => {
		expect(colored('bounds')).toContain(
			`     ${mark('l')}ist  every branch`,
		);
	});

	test('marks the whole of an emoji made of several characters, so the row keeps its width', () => {
		expect(colored('cluster')).toContain(
			`  ${mark('👩‍💻')} dev   a person`,
		);
	});

	test('on a terminal narrower than its rows, cuts each row at the edge and wraps none', async () => {
		const { screen } = await picking(
			[shown('commit', 'st'), ranked('st', 'status', ESCAPE)],
			{},
			{ rows: 12, columns: NARROW },
		);
		const frame = lastFrame(screen);
		expect(frame).toContain(
			[
				'  command  …',
				'▸ status   …',
				'  last     …',
				'  list     …',
				'  reset    …',
				'',
			].join('\n'),
		);
		const lines = frame.split('\n');
		for (const line of lines)
			expect(Bun.stringWidth(line)).toBeLessThanOrEqual(NARROW);
	});
});
