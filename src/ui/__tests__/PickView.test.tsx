import { describe, expect, test } from 'bun:test';

import { drive, matching, open, shown } from '../../testing/index.ts';
import type { Step, TerminalOutput } from '../../testing/index.ts';
import { POINTER } from '../glyphs.ts';
import type { Kept, PickRow, PickViewProps } from '../PickView.tsx';
import { pickView, presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

const ENTER = '\r';

const ESCAPE = '\u001b';

const DOWN = '\u001b[B';

const UP = '\u001b[A';

const BACKSPACE = '\u007f';

const TITLE = 'nt notes show';

const ROWS: readonly PickRow[] = [
	{ word: 'alpha', cells: ['alpha', 'the first'] },
	{ word: 'beta', cells: ['beta', 'the second'] },
	{ word: 'gamma', cells: ['gamma', 'the third'] },
	{ word: 'delta', cells: ['delta', 'the fourth'] },
];

/** A judge keeping the rows whose word holds the query, `ms` late. */
const lateBy =
	(ms: number) =>
	async (query: string): Promise<Kept> => {
		await Bun.sleep(ms);
		return {
			words: new Set(
				ROWS.flatMap(({ word }) =>
					word.includes(query) ? [word] : [],
				),
			),
		};
	};

/** The terminal the last view opened draws on. */
const drawing: { screen?: TerminalOutput } = {};

/**
 * Opens the pick view over `ROWS`, or `props`' rows, and drives it; the
 * result is the word picked, or undefined once cancelled.
 */
const picked = async (
	steps: readonly Step[],
	props: Partial<PickViewProps> = {},
	size?: { readonly rows?: number; readonly columns?: number },
) =>
	drive(
		open((stdin, stderr): Promise<string | undefined> => {
			drawing.screen = stderr;
			return presentView({
				io: { stdin, stdout: stderr, stderr },
				refusal: 'needs a terminal',
				view: pickView,
				props: (exit: Exit<string | undefined>) => ({
					title: TITLE,
					sub: 'which note',
					header: ['note', 'about'],
					rows: ROWS,
					onPick: word => exit.done(word),
					onCancel: () => exit.done(undefined),
					...props,
				}),
				onStderr: true,
			});
		}, size),
		steps,
	);

/** The last frame drawn, from its title on. */
const lastFrame = (screen: string): string =>
	screen.slice(screen.lastIndexOf(TITLE));

/** The word the frame's pointer is on. */
const pointedAt = (frame: string): string | undefined =>
	new RegExp(`${POINTER} (\\S+)`).exec(frame)?.[1];

describe('the pick view', () => {
	test('typing narrows the rows to those the query keeps, under the header, and enter picks the pointed one', async () => {
		const { result, screen } = await picked([
			shown('alpha', 'ga'),
			matching(/query ga[^]*▸ gamma/, ENTER, lastFrame),
		]);
		expect(result).toBe('gamma');
		expect(lastFrame(screen)).not.toContain('alpha');
		expect(screen).toContain('note   about');
		expect(screen).toContain('alpha  the first');
	});

	test('a query and its enter in one read pick the row the query keeps, waiting for an answer that comes late', async () => {
		const sync = await picked([shown('alpha', `de${ENTER}`)]);
		expect(sync.result).toBe('delta');
		const late = await picked([shown('alpha', `be${ENTER}`)], {
			keptBy: lateBy(150),
		});
		expect(late.result).toBe('beta');
	});

	test('q, j and k type into the query, and escape answers nothing', async () => {
		const { result, screen } = await picked([
			shown('alpha', 'q'),
			shown('query q', 'jk'),
			matching(
				/query qjk[^]*the query keeps no row/,
				ESCAPE,
				lastFrame,
			),
		]);
		expect(result).toBeUndefined();
		expect(screen).toContain('the query keeps no row');
	});

	test('backspace takes the last character back off the query', async () => {
		const { result } = await picked([
			shown('alpha', 'gx'),
			shown('the query keeps no row', BACKSPACE),
			matching(/query g\n[^]*▸ gamma/, ENTER, lastFrame),
		]);
		expect(result).toBe('gamma');
	});

	test('↓↓ and enter in one read pick the third row, and ↑ moves back', async () => {
		const third = await picked([
			shown('alpha', `${DOWN}${DOWN}${ENTER}`),
		]);
		expect(third.result).toBe('gamma');
		const second = await picked([
			shown('alpha', `${DOWN}${DOWN}`),
			matching(/▸ gamma/, UP, lastFrame),
			matching(/▸ beta/, ENTER, lastFrame),
		]);
		expect(second.result).toBe('beta');
	});

	test('a judge that keeps no answer leaves the rows shown and says why, and one that throws says what it threw', async () => {
		const aside = await picked([shown('stood aside', ESCAPE)], {
			initial: 'touched:today',
			keptBy: () => ({ words: null, notice: 'touched: stood aside' }),
		});
		expect(aside.result).toBeUndefined();
		for (const { word } of ROWS)
			expect(lastFrame(aside.screen)).toContain(word);
		const thrown = await picked([shown('the search failed', ESCAPE)], {
			initial: 'bogus:x',
			keptBy: async () => {
				throw new Error('the search failed: bogus is not a field');
			},
		});
		expect(thrown.result).toBeUndefined();
		expect(lastFrame(thrown.screen)).toContain('delta');
	});

	test('a judge that answers an order draws the kept rows in it, a kept word it leaves out after them, and enter picks the first', async () => {
		const { result, screen } = await picked(
			[matching(/▸ delta/, ENTER, lastFrame)],
			{
				initial: 'a',
				keptBy: () => ({
					words: new Set(['alpha', 'gamma', 'delta']),
					order: ['delta', 'beta', 'alpha'],
					marks: new Map([['delta', [4, 99]]]),
				}),
			},
		);
		expect(result).toBe('delta');
		expect(lastFrame(screen)).toMatch(
			/▸ delta  the fourth\n {2}alpha  the first\n {2}gamma  the third\n\n/,
		);
	});

	test('draws the words, the title and the query with their hidden characters written out, and picks the word as it is', async () => {
		const hostile = 'k\u001b]52;c;aGk=\u0007\u009b​';
		const { result, screen } = await picked(
			[shown('which note', ENTER)],
			{
				title: 'nt \u009d show',
				rows: [{ word: hostile, cells: [hostile] }],
			},
		);
		expect(result).toBe(hostile);
		expect(screen).toContain('k\\x1b]52;c;aGk=\\x07\\u{009b}\\u{200b}');
		expect(screen).toContain('nt \\u{009d} show');
		for (const raw of ['\u009b', '\u009d', '​'])
			expect(screen).not.toContain(raw);
	});

	test('on a narrow terminal the title is cut at the edge, and the hints by rank, enter and escape kept', async () => {
		const long = Array.from({ length: 12 }, (_, at) => `word${at}`);
		const { screen } = await picked(
			[shown('alpha', ESCAPE)],
			{ title: `nt ${long.join(' ')} TITLE-END` },
			{ rows: 24, columns: 40 },
		);
		expect(screen).not.toContain('TITLE-END');
		expect(screen).not.toContain('type filters');
		expect(screen).toContain('enter picks · esc cancels');
	});

	test('after the terminal shrinks, the window follows the pointer, so enter picks the row drawn pointed', async () => {
		const forty = Array.from({ length: 40 }, (_, at) => {
			const word = `n${String(at).padStart(2, '0')}`;
			return { word, cells: [word] };
		});
		const { result, screen } = await picked(
			[
				shown('1 to 20 of 40', DOWN.repeat(15)),
				matching(new RegExp(`${POINTER} n15`), '', lastFrame, () =>
					drawing.screen?.resize({ rows: 13 }),
				),
				shown('11 to 16 of 40', ENTER),
			],
			{ rows: forty, header: ['note'] },
			{ rows: 30 },
		);
		expect(pointedAt(lastFrame(screen))).toBe('n15');
		expect(result).toBe('n15');
	});
});
