import { describe, expect, test } from 'bun:test';
import type { EventEmitter } from 'node:events';

import { Text, useInput } from 'ink';
import type { ReactNode } from 'react';

import type { InputStream } from '../../core/streams.ts';
import { presentView } from '../../ui/screen.ts';
import type { Exit } from '../../ui/screen.ts';
import {
	capture,
	drive,
	keepingListeners,
	open,
	screen,
	shown,
} from '../index.ts';
import type { TerminalOutput, TerminalSize } from '../index.ts';

const LABEL = 'one two three four five';

interface ProbeProps {
	readonly label: string;
	readonly onKey: (key: string) => void;
}

function Probe({ label, onKey }: ProbeProps): ReactNode {
	useInput(input => onKey(input));
	return <Text>{label}</Text>;
}

const signalListeners = (): Record<string, number> =>
	Object.fromEntries(
		process
			.eventNames()
			.flatMap(name =>
				typeof name === 'string' && name.startsWith('SIG')
					? [[name, process.listenerCount(name)]]
					: [],
			),
	);

/** Draws `Probe` on a fake terminal, `onKey` ending it through `exit`. */
const probing = <T,>(
	stdin: InputStream,
	stdout: TerminalOutput,
	onKey: (exit: Exit<T>, key: string) => void,
) =>
	presentView({
		io: { stdin, stdout, stderr: capture() },
		refusal: 'needs a terminal',
		view: () => Promise.resolve(Probe),
		props: (exit: Exit<T>) => ({
			label: LABEL,
			onKey: key => onKey(exit, key),
		}),
	});

describe('the fake terminal', () => {
	test('is 80 by 24 unless sized', () => {
		const sized = (out: TerminalSize) => ({
			columns: out.columns,
			rows: out.rows,
		});

		expect(sized(screen())).toEqual({ columns: 80, rows: 24 });
		expect(sized(screen({ rows: 10 }))).toEqual({
			columns: 80,
			rows: 10,
		});
	});

	test('resizes as a window does, emitting resize once it has its new size', () => {
		const out = screen({ columns: 40, rows: 10 });
		const seen: TerminalSize[] = [];
		out.on('resize', () =>
			seen.push({ columns: out.columns, rows: out.rows }),
		);
		out.resize({ columns: 12 });
		expect(seen).toEqual([{ columns: 12, rows: 10 }]);
	});

	test('a view opens at the size open is given, and lays out again on a resize', async () => {
		const opened = open(
			(stdin, stdout) =>
				probing<string>(stdin, stdout, (exit, key) => exit.done(key)),
			{ columns: 40, rows: 5 },
		);
		expect([opened.out.columns, opened.out.rows]).toEqual([40, 5]);
		const { screen: drawn } = await drive(opened, [
			{
				...shown(LABEL, ''),
				act: () => opened.out.resize({ columns: 10 }),
			},
			shown('one two\nthree four', 'y'),
		]);
		expect(drawn).toContain(LABEL);
	});
});

describe('drive', () => {
	test('leaves the signal listeners on the process as they were', async () => {
		const before = signalListeners();
		await drive(
			open((stdin, stdout) =>
				probing<string>(stdin, stdout, (exit, key) => exit.done(key)),
			),
			[shown(LABEL, 'y')],
		);
		expect(signalListeners()).toEqual(before);
	});
});

describe('keepingListeners', () => {
	const EVENT = 'cli-core-probe';

	const events: EventEmitter = process;

	const kept = () => undefined;

	const added = () => undefined;

	test('takes off what the run added for the events it names, and keeps the rest', async () => {
		events.on(EVENT, kept);
		try {
			const ran = keepingListeners(
				() => {
					events.on(EVENT, added);
					throw new Error('the run broke');
				},
				event => event === EVENT,
			);
			await expect(ran).rejects.toThrow('the run broke');
			expect(events.listeners(EVENT)).toEqual([kept]);
		} finally {
			events.off(EVENT, kept);
		}
	});
});
