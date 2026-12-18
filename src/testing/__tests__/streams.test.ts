import { describe, expect, test } from 'bun:test';

import { stdinText } from '../../core/stdin.ts';
import type { Streams } from '../../core/streams.ts';
import { interactive, rawModeCapable } from '../../core/terminal.ts';
import { Refusal } from '../../core/errors.ts';
import {
	OFF_TERMINAL,
	refusedOffTerminal,
	stdin,
	terminalStreams,
} from '../index.ts';

describe('stdin', () => {
	test('holds its lines, each closed, then its text as given, then ends', async () => {
		expect(
			await stdinText(
				stdin({ tty: false, lines: ['one', 'two'], text: 'q\u001B[A' }),
			),
		).toBe('one\ntwo\nq\u001B[A');
		expect(await stdinText(stdin({ tty: true, text: 'raw' }))).toBe(
			'raw',
		);
	});

	test('takes raw mode as a terminal, unless raw is false', () => {
		expect(rawModeCapable(stdin({ tty: true }))).toBe(true);
		expect(rawModeCapable(stdin({ tty: true, raw: false }))).toBe(
			false,
		);
		expect(rawModeCapable(stdin({ tty: false }))).toBe(false);
	});
});

const onTerminal = (streams: Streams) =>
	[streams.stdin, streams.stdout, streams.stderr].map(
		stream => stream.isTTY === true,
	);

/**
 * Refuses with `reason` unless every leg is a terminal a screen can
 * use.
 */
const asking = (reason: string) => (streams: Streams) =>
	interactive(streams, 'screen')
		? Promise.resolve('asked')
		: Promise.reject(new Refusal(reason));

describe('terminalStreams', () => {
	test('puts every leg on a terminal a screen can use, sized as asked', () => {
		const streams = terminalStreams({
			size: { columns: 40, rows: 10 },
		});
		expect(interactive(streams, 'screen')).toBe(true);
		expect([streams.stdout.columns, streams.stdout.rows]).toEqual([
			40, 10,
		]);
		streams.stdout.write('kept\n');
		expect(streams.stdout.text()).toBe('kept\n');
	});

	test('takes the legs piped names off the terminal, each captured', () => {
		const streams = terminalStreams({ piped: ['stdin', 'stdout'] });
		expect(onTerminal(streams)).toEqual([false, false, true]);
		streams.stdout.write('kept\n');
		expect(streams.stdout.text()).toBe('kept\n');
	});
});

describe('refusedOffTerminal', () => {
	test('is each leg alone off a terminal', () => {
		expect(OFF_TERMINAL).toEqual(['stdin', 'stdout', 'stderr']);
	});

	test('answers the refusal of each leg off a terminal, holding every text', async () => {
		const refusals = await refusedOffTerminal(
			asking('pick needs a terminal'),
			'pick',
			'terminal',
		);
		expect(refusals.map(({ message }) => message)).toEqual([
			'pick needs a terminal',
			'pick needs a terminal',
			'pick needs a terminal',
		]);
	});

	test('fails where a leg off a terminal does not refuse', async () => {
		const lenient = (streams: Streams) =>
			streams.stderr.isTTY === true
				? asking('refused')(streams)
				: Promise.resolve('asked');

		await expect(
			refusedOffTerminal(lenient, 'refused'),
		).rejects.toThrow('with stderr off a terminal: expected a Refusal');
	});
});
