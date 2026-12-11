import { describe, expect, test } from 'bun:test';
import type { EventEmitter } from 'node:events';

import { Text, useInput } from 'ink';
import type { ReactNode } from 'react';

import { presentView } from '../../ui/screen.ts';
import type { Exit } from '../../ui/screen.ts';
import {
	capture,
	drive,
	keepingListeners,
	open,
	shown,
} from '../index.ts';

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

describe('drive', () => {
	test('leaves the signal listeners on the process as they were', async () => {
		const before = signalListeners();
		await drive(
			open((stdin, stdout) =>
				presentView({
					io: { stdin, stdout, stderr: capture() },
					refusal: 'needs a terminal',
					view: () => Promise.resolve(Probe),
					props: (exit: Exit<string>) => ({
						label: 'probing',
						onKey: key => exit.done(key),
					}),
				}),
			),
			[shown('probing', 'y')],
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
