import { describe, expect, test } from 'bun:test';

import type { Offer } from '../../args/offers.ts';
import type { Context, Resolution } from '../../core/command.ts';
import type { Streams } from '../../core/streams.ts';
import { invocationOf } from '../../core/resolve.ts';
import {
	drive,
	open,
	refused,
	refusedOffTerminal,
	shown,
	terminalStreams,
	testContext,
} from '../../testing/index.ts';
import type { Step } from '../../testing/index.ts';
import { picker } from '../screen.ts';
import type { PickerSpec } from '../screen.ts';

const ENTER = '\r';

const ESCAPE = '\u001b';

const WANTED = { metavar: 'NAME', words: ['notes', 'show'] } as const;

const NOTES: readonly (string | Offer)[] = [
	{ word: 'a', description: 'the first' },
	'b',
];

/** A context over `streams`, `nt notes show` typed. */
const over = (streams: Streams): Context =>
	testContext('/', {
		...streams,
		invocation: invocationOf('nt', WANTED.words, () => {}),
	});

const resolving = (spec: Partial<PickerSpec>, streams: Streams) =>
	picker({ choices: () => NOTES, noun: 'note', ...spec })(
		over(streams),
		WANTED,
	);

/** Opens the picker of `spec` on a fake terminal and drives it. */
const picking = (
	steps: readonly Step[],
	spec: Partial<PickerSpec> = {},
): Promise<{
	readonly result: Resolution | undefined;
	screen: string;
}> =>
	drive(
		open((stdin, stderr) =>
			resolving(spec, {
				stdin,
				stdout: terminalStreams().stdout,
				stderr,
			}),
		),
		steps,
	);

describe('a picker', () => {
	test('off a terminal on any stream, refuses naming the words it would offer, exit 2', async () => {
		const refusals = await refusedOffTerminal(
			streams => resolving({}, streams),
			'which note: a, b',
		);
		for (const refusal of refusals) expect(refusal.exitCode).toBe(2);
	});

	test('with nothing to pick, refuses which noun: none, on a terminal or off one', async () => {
		const none = { choices: () => [] };
		const onTerminal = await refused(
			resolving(none, terminalStreams()),
			'which note: none',
		);
		expect(onTerminal.exitCode).toBe(2);
		await refusedOffTerminal(
			streams => resolving(none, streams),
			'which note: none',
		);
	});

	test('names words with their hidden characters written out', async () => {
		await refused(
			resolving(
				{ choices: () => ['a\u001b[2J', 'b​'] },
				terminalStreams({ piped: ['stdin'] }),
			),
			'which note: a\\x1b[2J, b\\u{200b}',
		);
	});

	test('on a terminal, picks a word as the completing resolution, titled with the run so far and which noun it asks', async () => {
		const { result, screen } = await picking([
			shown('the first', `b${ENTER}`),
		]);
		expect(result).toEqual({ word: 'b', completes: true });
		expect(screen).toContain('nt notes show  which note');
		expect(screen).toContain('a  the first');
	});

	test('draws its screen with the theme its spec names', async () => {
		const { screen } = await picking([shown('> a', ESCAPE)], {
			theme: { pointer: { glyph: '>' } },
		});
		expect(screen).not.toContain('▸');
	});

	test('esc cancels, answering no resolution', async () => {
		const { result } = await picking([shown('the first', ESCAPE)]);
		expect(result).toBeUndefined();
	});

	test("takes the spec's header, cells, title and sub over its own", async () => {
		const { screen } = await picking([shown('which one', ESCAPE)], {
			choices: () => [{ word: 'a', cells: ['A', 'cell'] }],
			header: ['id', 'what'],
			title: ctx => `${ctx.invocation.program} picks`,
			sub: 'which one',
		});
		expect(screen).toContain('nt picks  which one');
		expect(screen).toContain('id  what');
		expect(screen).toContain('A   cell');
	});

	test('asks its choices and its judge over the run, under a signal aborted once the pick ends', async () => {
		const signals: AbortSignal[] = [];
		const queries: string[] = [];
		const { result } = await picking([shown('kept a', `a${ENTER}`)], {
			choices: (ctx, signal) => {
				signals.push(signal);
				expect(ctx.invocation.words).toEqual(WANTED.words);
				return NOTES;
			},
			keptBy: async (query, ctx, signal) => {
				signals.push(signal);
				queries.push(query);
				return {
					words: new Set(query === '' ? ['a', 'b'] : ['a']),
					notice: query === '' ? 'kept a and b' : 'kept a',
				};
			},
		});
		expect(result).toEqual({ word: 'a', completes: true });
		expect(queries).toEqual(['', 'a']);
		expect(signals.length).toBeGreaterThan(1);
		for (const signal of signals) expect(signal.aborted).toBe(true);
	});
});
