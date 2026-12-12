import { describe, expect, test } from 'bun:test';

import { Text } from 'ink';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import type { Step } from '../../testing/index.ts';
import { useHelp } from '../hooks/useHelp.ts';
import { useKeyed } from '../hooks/useKeyed.ts';
import { listsKeys, STOP, WAIT } from '../keys.ts';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

/** How long the rows take to answer, so keys sent before then wait. */
const ANSWER_MS = 300;

interface RowsProps {
	readonly onEnd: (how: string) => void;
	/** Whether enter waits until the rows have answered. */
	readonly answers?: boolean;
}

/**
 * Three rows: j and k move, enter ends on the row, waiting for the rows
 * where they answer late, q quits, and ? lists the keys.
 */
function Rows({ onEnd, answers = false }: RowsProps): ReactNode {
	const help = useHelp();
	const [answered, setAnswered] = useState(!answers);
	useEffect(() => {
		const timer = setTimeout(() => setAnswered(true), ANSWER_MS);
		return () => clearTimeout(timer);
	}, []);
	const [at] = useKeyed(
		0,
		() => [
			listsKeys(help),
			{
				keys: ['down', 'j'],
				does: 'down',
				act: now => Math.min(2, now + 1),
			},
			{
				keys: ['up', 'k'],
				does: 'up',
				act: now => Math.max(0, now - 1),
			},
			{
				keys: ['enter'],
				does: 'ends',
				act: now => {
					if (!answered) return WAIT;
					onEnd(`row ${now}`);
					return STOP;
				},
			},
			{
				keys: ['q'],
				does: 'quits',
				act: () => {
					onEnd('quit');
					return STOP;
				},
			},
		],
		{ help },
	);
	return (
		<Text>
			{`${answered ? 'answered' : 'reading'} row ${at}${help.open ? ' · keys open' : ''}`}
		</Text>
	);
}

const driveRows = (steps: readonly Step[], answers = false) =>
	drive(
		open((stdin, stdout) =>
			presentView({
				io: { stdin, stdout, stderr: stdout },
				refusal: 'needs a terminal',
				view: () => Promise.resolve(Rows),
				props: (exit: Exit<string>) => ({
					onEnd: how => exit.done(how),
					answers,
				}),
			}),
		),
		steps,
	);

describe('useKeyed', () => {
	test('acts on each key of a burst in turn, a carriage return as enter', async () => {
		const { result } = await driveRows([shown('row 0', 'jj\r')]);
		expect(result).toBe('row 2');
	});

	test('opens the ? list and closes it on q in one write, and the key after them reaches the table', async () => {
		const { result, screen } = await driveRows([
			shown('row 0', '?qj'),
			shown('row 1', '\r'),
		]);
		expect(screen).not.toContain('keys open');
		expect(result).toBe('row 1');
	});

	test('takes q to close an open ? list before the table, and the next q to quit', async () => {
		const { result, screen } = await driveRows([
			shown('row 0', '?'),
			shown('keys open', 'qq'),
		]);
		expect(result).toBe('quit');
		expect(screen).toContain('keys open');
	});

	test('holds a key that WAITs and the keys after it, sent later too, until the render that answers it', async () => {
		const { result } = await driveRows(
			[shown('reading row 0', 'j\r'), shown('reading row 1', 'k')],
			true,
		);
		expect(result).toBe('row 1');
	});
});
