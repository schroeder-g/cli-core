import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { uniq } from 'es-toolkit/array';
import { Box, renderToString, Text, useAnimation, useInput } from 'ink';
import type { ReactNode } from 'react';

import { widthOf } from '../../core/text.ts';
import { drive, open } from '../../testing/index.ts';
import { Spinner } from '../atoms/Spinner.tsx';
import { LOOKS } from '../glyphs.ts';
import { LoadingState } from '../molecules/LoadingState.tsx';
import { OrderedList } from '../molecules/OrderedList.tsx';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

/** Where Ink begins and ends each frame it writes. */
const FRAME_START = '\u001b[?2026h';

const FRAME_END = '\u001b[?2026l';

/** A turning spinner's glyphs, in order. */
const FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

const linesOf = (node: ReactNode, columns = 40): string[] =>
	stripVTControlCharacters(renderToString(node, { columns })).split(
		'\n',
	);

const widest = (lines: readonly string[]): number =>
	widthOf(lines, line => line);

/** The first line of each frame written. */
const rowsOf = (raw: string): string[] =>
	raw
		.split(FRAME_START)
		.slice(1)
		.map(
			frame =>
				stripVTControlCharacters(frame.split(FRAME_END)[0] ?? '').split(
					'\n',
				)[0] ?? '',
		)
		.filter(row => row !== '');

/**
 * Draws `View` on a terminal until `until` holds of what was written,
 * escapes included, then quits it and answers all of it.
 */
async function watch(
	View: (props: { readonly onQuit: () => void }) => ReactNode,
	until: (raw: string) => boolean,
): Promise<string> {
	const opened = open((stdin, stdout) =>
		presentView({
			io: { stdin, stdout, stderr: stdout },
			refusal: 'needs a terminal',
			view: () => Promise.resolve(View),
			props: (exit: Exit<string>) => ({
				onQuit: () => exit.done('quit'),
			}),
		}),
	);
	const { raw } = await drive(opened, [
		{
			label: 'the ticks',
			// The raw text: `until`'s own has lost the frame markers.
			until: () => until(opened.out.text()),
			key: 'q',
		},
	]);
	return raw;
}

const useQuit = (onQuit: () => void): void => {
	useInput(input => {
		if (input === 'q') onQuit();
	});
};

/**
 * A spinner, a second that mounts between two of its ticks, then the
 * second alone.
 */
function Staggered({ onQuit }: { readonly onQuit: () => void }) {
	useQuit(onQuit);
	const { frame } = useAnimation({ interval: 120 });
	return (
		<Text>
			{frame < 3 ? <Spinner key='first' /> : null}
			{frame > 0 ? <Spinner key='second' /> : null}
		</Text>
	);
}

/** Two still spinners, beside a count that goes on ticking. */
function Still({ onQuit }: { readonly onQuit: () => void }) {
	useQuit(onQuit);
	const { frame } = useAnimation({ interval: 50 });
	return (
		<Text>
			<Spinner animate={false} />
			<Spinner animate={false} />
			{` ${frame}`}
		</Text>
	);
}

/** A loading row, beside a count that goes on ticking. */
function Spoken({ onQuit }: { readonly onQuit: () => void }) {
	useQuit(onQuit);
	const { frame } = useAnimation({ interval: 50 });
	return (
		<Box flexDirection='column'>
			<LoadingState label='fetching' />
			<Text>{`tick ${Math.min(frame, 3)}`}</Text>
		</Box>
	);
}

/** Whether the second spinner was left turning alone for three frames. */
const handedOver = (rows: readonly string[]): boolean => {
	const paired = rows.findLastIndex(row => row.length === 2);
	return paired >= 0 && uniq(rows.slice(paired + 1)).length >= 3;
};

describe('what a screen shows while it waits', () => {
	test('spinners share one clock', async () => {
		const rows = rowsOf(
			await watch(Staggered, raw => handedOver(rowsOf(raw))),
		);
		for (const row of rows.filter(({ length }) => length === 2)) {
			expect(row[1]).toBe(row[0]);
		}
		// One frame on at each change, two where Ink drew two as one.
		const drawn = rows.map(row => FRAMES.indexOf(row.charAt(0)));
		for (const [at, frame] of drawn.entries()) {
			const before = drawn[at - 1] ?? frame;
			expect([0, 1, 2]).toContain(
				(frame - before + FRAMES.length) % FRAMES.length,
			);
		}

		const still = rowsOf(
			await watch(Still, raw =>
				rowsOf(raw).some(row => Number(row.split(' ')[1]) >= 3),
			),
		);
		const { glyph } = LOOKS.busy;
		expect(uniq(still.map(row => row.split(' ')[0]))).toEqual([
			`${glyph}${glyph}`,
		]);
	});

	test('a screen reader hears what is waited on, and no mark', async () => {
		const before = process.env['INK_SCREEN_READER'];
		process.env['INK_SCREEN_READER'] = 'true';
		try {
			const raw = await watch(Spoken, text => text.includes('tick 3'));
			expect(raw).toContain('fetching');
			expect(raw).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/);
		} finally {
			if (before === undefined) delete process.env['INK_SCREEN_READER'];
			else process.env['INK_SCREEN_READER'] = before;
		}
	});

	test('a loading state names what it waits on', () => {
		const [line, ...rest] = linesOf(<LoadingState label='fetching' />);
		expect(line).toMatch(/^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] fetching$/);
		expect(rest).toEqual([]);

		const still = (label: string, elapsed?: number, columns?: number) =>
			linesOf(
				<LoadingState
					label={label}
					elapsed={elapsed}
					animate={false}
				/>,
				columns,
			);

		const { glyph } = LOOKS.busy;
		expect(still('fetching', 3400)).toEqual([`${glyph} fetching 3s`]);
		for (const elapsed of [-1, Number.NaN]) {
			expect(still('fetching', elapsed)).toEqual([
				`${glyph} fetching 0s`,
			]);
		}
		expect(still('fetching\r\nrecords')).toEqual([
			`${glyph} fetching records`,
		]);

		const narrow = still('fetching every record there is', 3400, 16);
		expect(narrow).toHaveLength(1);
		expect(widest(narrow)).toBeLessThanOrEqual(16);
		expect(narrow[0]).toEndWith('… 3s');
		for (const columns of [2, 4, 6]) {
			const cut = still('fetching', 125_000, columns);
			expect(cut).toHaveLength(1);
			expect(widest(cut)).toBeLessThanOrEqual(columns);
		}
	});

	test('an ordered list aligns its numbers', () => {
		const items = Array.from({ length: 12 }, (_, at) => ({
			label: `step ${at + 1}`,
			...(at === 1
				? { items: [{ label: 'first' }, { label: 'second' }] }
				: {}),
		}));
		const lines = linesOf(<OrderedList items={items} />);
		expect(lines.slice(0, 5)).toEqual([
			' 1. step 1',
			' 2. step 2',
			'    1. first',
			'    2. second',
			' 3. step 3',
		]);
		expect(lines.at(-1)).toBe('12. step 12');
		expect(lines).toHaveLength(14);

		const narrow = linesOf(<OrderedList items={items} />, 8);
		expect(narrow).toHaveLength(14);
		expect(widest(narrow)).toBeLessThanOrEqual(8);

		expect(
			linesOf(<OrderedList items={[{ label: 'one\ntwo' }]} />),
		).toEqual(['1. one two']);

		// A box too short for the list cuts it at the bottom.
		const short = linesOf(
			<Box
				flexDirection='column'
				height={3}
				overflow='hidden'
			>
				<LoadingState
					label='fetching'
					animate={false}
				/>
				<OrderedList items={items} />
			</Box>,
		);
		expect(short).toEqual([
			`${LOOKS.busy.glyph} fetching`,
			' 1. step 1',
			' 2. step 2',
		]);
	});
});
