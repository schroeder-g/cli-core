import { describe, expect, test } from 'bun:test';

import { Text, useInput } from 'ink';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { Frame } from '../Frame.tsx';
import type { Hint } from '../hints.ts';
import { QueryLine } from '../molecules/QueryLine.tsx';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

const TITLE = 'Rows  over a list';

const HINTS: readonly Hint[] = [['q', 'quits']];

interface ProbeProps {
	readonly onEnd: () => void;
	readonly bar?: boolean;
	readonly notice?: string;
	readonly help?: readonly Hint[];
}

/** A frame whose body fills the rows it is handed, q ending it. */
function Probe({ onEnd, bar, notice, help }: ProbeProps): ReactNode {
	useInput(input => {
		if (input === 'q') onEnd();
	});
	return (
		<Frame
			title='Rows'
			sub='over a list'
			bar={bar === true ? <QueryLine query='ab' /> : undefined}
			notice={notice}
			hints={HINTS}
			help={help ?? false}
		>
			{rows =>
				Array.from({ length: rows }, (_, at) => (
					<Text key={at}>
						{at === 0 ? `budget ${rows}` : `body ${at}`}
					</Text>
				))
			}
		</Frame>
	);
}

/** The last frame drawn on a terminal `rows` tall, its lines. */
async function framed(
	rows: number,
	props: Omit<ProbeProps, 'onEnd'> = {},
	marker = 'budget',
): Promise<string[]> {
	const { screen } = await drive(
		open(
			(stdin, stdout) =>
				presentView({
					io: { stdin, stdout, stderr: stdout },
					refusal: 'needs a terminal',
					view: () => Promise.resolve(Probe),
					props: (exit: Exit<undefined>) => ({
						...props,
						onEnd: () => exit.done(undefined),
					}),
				}),
			{ columns: 40, rows },
		),
		[shown(marker, 'q')],
	);
	return screen.slice(screen.lastIndexOf(TITLE)).trimEnd().split('\n');
}

describe('Frame', () => {
	test('hands its body the rows left by the title, the gaps, the notice, the hints and the line the cursor rests on', async () => {
		const lines = await framed(24);
		expect(lines).toHaveLength(23);
		expect(lines[0]).toBe(TITLE);
		expect(lines[2]).toBe('budget 18');
		expect(lines.at(-1)).toBe('q quits');
	});

	test('takes a row and a gap more for a bar under the title', async () => {
		const lines = await framed(24, { bar: true });
		expect(lines).toHaveLength(23);
		expect(lines[2]).toBe('query ab');
		expect(lines[4]).toBe('budget 16');
	});

	test('drops the gaps below 14 rows', async () => {
		const plain = await framed(13);
		expect(plain).toHaveLength(12);
		expect(plain[1]).toBe('budget 9');
		const barred = await framed(13, { bar: true });
		expect(barred).toHaveLength(12);
		expect(barred.slice(0, 3)).toEqual([TITLE, 'query ab', 'budget 8']);
	});

	test('keeps the notice row whether or not it says anything, so the hints hold still', async () => {
		const quiet = await framed(13);
		const said = await framed(13, { notice: 'the rows are stale' });
		expect(quiet.at(-2)).toBe('');
		expect(said.at(-2)).toBe('the rows are stale');
		expect(said).toHaveLength(quiet.length);
	});

	test('draws the ? list in place of the body while it is open', async () => {
		const lines = await framed(
			24,
			{ help: [['q', 'quits the rows']] },
			'quits the rows',
		);
		expect(lines.join('\n')).toContain('keys · ? or q closes');
		expect(lines.join('\n')).not.toContain('budget');
		expect(lines.at(-1)).toBe('q quits');
	});
});
