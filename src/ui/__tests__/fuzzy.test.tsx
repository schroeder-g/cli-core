import { describe, expect, test } from 'bun:test';

import { shown } from '../../testing/index.ts';
import { fuzzyKept, fuzzyMatch } from '../fuzzy.ts';
import {
	accented,
	lastFrame,
	picking,
	ranked,
	ROWS,
} from './fuzzy-scenes.tsx';

const ENTER = '\r';

const ESCAPE = '\u001b';

/** A column count narrower than every row of `ROWS` and its hints. */
const NARROW = 12;

/** Underlined in magenta, the accent of the scene's theme. */
const mark = (text: string): string =>
	`\u001b[4m\u001b[35m${text}\u001b[39m\u001b[24m`;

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
		expect([...(kept.words ?? [])].toSorted()).toEqual([
			'last',
			'list',
			'reset',
			'status',
		]);
		expect(kept.marks?.get('reset')).toEqual([2, 4]);
		expect(fuzzyKept(ROWS)('').order).toEqual(
			ROWS.map(({ word }) => word),
		);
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

	test('draws the matched characters underlined in the theme’s accent, wherever the first cell stands in its column', () => {
		const lines = accented().split('\n');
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

	test('on a terminal narrower than its rows, cuts every line at the edge', async () => {
		const { screen } = await picking(
			[shown('commit', 'st'), ranked('st', 'status', ESCAPE)],
			{},
			{ rows: 12, columns: NARROW },
		);
		const lines = lastFrame(screen).split('\n');
		expect(lines.some(line => line.includes('status'))).toBe(true);
		for (const line of lines)
			expect(Bun.stringWidth(line)).toBeLessThanOrEqual(NARROW);
	});
});
