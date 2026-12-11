import { describe, expect, test } from 'bun:test';

import { Text } from 'ink';

import { again, drive, open, shown } from '../../testing/index.ts';
import type { Step } from '../../testing/index.ts';
import { useHelp } from '../hooks/useHelp.ts';
import { useScreen } from '../hooks/useScreen.ts';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

/**
 * Three rows under `useScreen` and its ? list: q ends as `quit`, x as
 * its row.
 */
function Rows({ onEnd }: { readonly onEnd: (how: string) => void }) {
	const help = useHelp();
	const { index } = useScreen(3, {
		onQuit: () => onEnd('quit'),
		onKey: (input, _key, at) => {
			if (input === 'x') onEnd(`x on row ${at}`);
		},
		help,
	});
	return (
		<Text>{`row ${index}${help.open ? ' · keys open' : ''}`}</Text>
	);
}

const rows = () => Promise.resolve(Rows);

const driveRows = (steps: readonly Step[]) =>
	drive(
		open((stdin, stdout) =>
			presentView({
				io: { stdin, stdout, stderr: stdout },
				refusal: 'needs a terminal',
				view: rows,
				props: (exit: Exit<string>) => ({
					onEnd: how => exit.done(how),
				}),
			}),
		),
		steps,
	);

describe('useScreen', () => {
	test('moves once for each key, sent one at a time', async () => {
		const { result } = await driveRows([
			shown('row 0', 'j'),
			shown('row 1', 'j'),
			shown('row 2', 'x'),
		]);
		expect(result).toBe('x on row 2');
	});

	test('moves once for each key of a run sent in one write', async () => {
		const { result } = await driveRows([
			shown('row 0', 'jj'),
			shown('row 2', 'kx'),
		]);
		expect(result).toBe('x on row 1');
	});

	test('hands a key of a run the row the keys before it left', async () => {
		const { result } = await driveRows([shown('row 0', 'jjjx')]);
		expect(result).toBe('x on row 2');
	});

	test('quits on a q after a move in the same write', async () => {
		const { result } = await driveRows([shown('row 0', 'jq')]);
		expect(result).toBe('quit');
	});
});

describe('useHelp', () => {
	test('opens on ? and closes on q, sent one at a time', async () => {
		const { result, screen } = await driveRows([
			shown('row 0', '?'),
			shown('row 0 · keys open', 'q'),
			again('row 0\n', 'x'),
		]);
		expect(screen).toContain('keys open');
		expect(result).toBe('x on row 0');
	});

	test('opens on ? and closes on q sent in one write, so the key after them reaches the screen', async () => {
		const { result, screen } = await driveRows([
			shown('row 0', '?qj'),
			shown('row 1', 'x'),
		]);
		expect(screen).not.toContain('keys open');
		expect(result).toBe('x on row 1');
	});
});
