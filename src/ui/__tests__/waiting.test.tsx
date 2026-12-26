import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { uniq } from 'es-toolkit/array';
import { renderToString, Text, useAnimation, useInput } from 'ink';
import type { ReactNode } from 'react';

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

const linesOf = (node: ReactNode, columns = 40): string[] =>
	stripVTControlCharacters(renderToString(node, { columns })).split(
		'\n',
	);

const widest = (lines: readonly string[]): number =>
	Math.max(...lines.map(line => Bun.stringWidth(line)));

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
 * Draws `View` on a terminal until `until` holds of the rows written,
 * then quits it and answers every row.
 */
async function watch(
	View: (props: { readonly onQuit: () => void }) => ReactNode,
	until: (rows: readonly string[]) => boolean,
): Promise<string[]> {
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
			until: () => until(rowsOf(opened.out.text())),
			key: 'q',
		},
	]);
	return rowsOf(raw);
}

const useQuit = (onQuit: () => void): void => {
	useInput(input => {
		if (input === 'q') onQuit();
	});
};

/** A spinner, and a second that mounts between two of its ticks. */
function Staggered({ onQuit }: { readonly onQuit: () => void }) {
	useQuit(onQuit);
	const { frame } = useAnimation({ interval: 120 });
	return (
		<Text>
			<Spinner />
			{frame > 0 ? <Spinner /> : null}
		</Text>
	);
}

/** Two spinners mounted together. */
function Together({ onQuit }: { readonly onQuit: () => void }) {
	useQuit(onQuit);
	return (
		<Text>
			<Spinner />
			<Spinner />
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

const pairs = (rows: readonly string[]): string[] =>
	rows.filter(row => row.length === 2);

describe('what a screen shows while it waits', () => {
	test('spinners share one clock', async () => {
		for (const View of [Together, Staggered]) {
			const rows = pairs(
				await watch(View, now => uniq(pairs(now)).length > 3),
			);
			for (const row of rows) {
				expect(row[1]).toBe(row[0]);
			}
		}

		const still = await watch(Still, now =>
			now.some(row => row.endsWith(' 3')),
		);
		const { glyph } = LOOKS.busy;
		expect(uniq(still.map(row => row.split(' ')[0]))).toEqual([
			`${glyph}${glyph}`,
		]);
	});

	test('a loading state names what it waits on', () => {
		expect(linesOf(<LoadingState label='fetching' />)).toEqual([
			'⠋ fetching',
		]);
		expect(
			linesOf(
				<LoadingState
					label='fetching'
					elapsed={3400}
				/>,
			),
		).toEqual(['⠋ fetching 3s']);

		const narrow = linesOf(
			<LoadingState
				label='fetching every record there is'
				elapsed={3400}
			/>,
			16,
		);
		expect(narrow).toHaveLength(1);
		expect(widest(narrow)).toBeLessThanOrEqual(16);
		expect(narrow[0]).toEndWith('… 3s');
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
	});
});
