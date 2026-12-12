import { describe, expect, test } from 'bun:test';

import {
	integer,
	object,
	option,
	optional,
	resolvedArgument,
	string,
} from '../../args/index.ts';
import {
	hermetic,
	runCaptured,
	testContext,
	usageError,
} from '../../testing/index.ts';
import type { Resolution, Resolver, Wanted } from '../command.ts';
import { commands } from '../program.ts';
import { config } from './fixture.ts';

const { leaf, group, program } = commands(config).over();

const opts = { load: hermetic(config) };

/** A resolver answering `answers` in turn, the wants it was asked kept. */
const answering = (...answers: (Resolution | undefined)[]) => {
	const asked: Wanted[] = [];

	const resolver: Resolver = async (_ctx, wanted) => {
		asked.push({ ...wanted, words: [...wanted.words] });
		return answers.shift();
	};

	return { asked, resolver };
};

const picked = (word: string): Resolution => ({
	word,
	completes: true,
});

/** `nt notes show [NAME] [--loud]`, `show` writing what it got. */
const showing = (resolver: Resolver) =>
	program({
		name: 'nt',
		commands: [
			group({
				name: 'notes',
				description: 'Keep notes.',
				commands: [
					leaf({
						name: 'show',
						description: 'Show a note.',
						args: object({
							name: resolvedArgument(string({ metavar: 'NAME' }), {
								metavar: 'NAME',
								description: [],
								resolver,
							}),
							quiet: optional(option('--loud')),
						}),
						plan: ({ name }) => ({
							readOnly: true,
							run: ctx => {
								ctx.out(
									`${name} after ${ctx.invocation.words.join(' ')}`,
								);
								return 0;
							},
						}),
					}),
					leaf({
						name: 'count',
						description: 'Count to a number.',
						args: object({
							to: resolvedArgument(integer({ metavar: 'TO' }), {
								metavar: 'TO',
								description: [],
								resolver,
							}),
						}),
						plan: ({ to }) => ({
							readOnly: true,
							run: ctx => {
								ctx.out(`to ${to + 1}`);
								return 0;
							},
						}),
					}),
					leaf({
						name: 'pair',
						description: 'Show two notes.',
						args: object({
							first: resolvedArgument(string({ metavar: 'FIRST' }), {
								metavar: 'FIRST',
								description: [],
								resolver,
							}),
							nested: object({
								second: resolvedArgument(
									string({ metavar: 'SECOND' }),
									{ metavar: 'SECOND', description: [], resolver },
								),
							}),
						}),
						plan: ({ first, nested: { second } }) => ({
							readOnly: true,
							run: ctx => {
								ctx.out(`${first} ${second}`);
								return 0;
							},
						}),
					}),
				],
			}),
		],
		session: () => ({ context: base => base }),
	});

describe('an argument left out', () => {
	test('is resolved before its leaf plans, the planner getting the word', async () => {
		const { asked, resolver } = answering(picked('a'));
		const ran = await runCaptured(
			showing(resolver).run,
			['notes', 'show'],
			opts,
		);
		expect(ran.stdout).toBe('a after notes show a\n');
		expect(ran.code).toBe(0);
		expect(asked).toEqual([
			{ metavar: 'NAME', words: ['notes', 'show'] },
		]);
	});

	test('typed asks no resolver', async () => {
		const { asked, resolver } = answering(picked('a'));
		const ran = await runCaptured(
			showing(resolver).run,
			['notes', 'show', 'x'],
			opts,
		);
		expect(ran.stdout).toBe('x after notes show x\n');
		expect(asked).toEqual([]);
	});

	test('is spliced after every word, a flag typed after the leaf among them', async () => {
		const { resolver } = answering(picked('a'));
		const ran = await runCaptured(
			showing(resolver).run,
			['notes', 'show', '--loud'],
			opts,
		);
		expect(ran.stdout).toBe('a after notes show --loud a\n');
	});

	test('starting with - is spliced after a --, unless one already ends the options', async () => {
		for (const [argv, words] of [
			[['notes', 'show'], 'notes show -- -x'],
			[['notes', 'show', '--'], 'notes show -- -x'],
		] as const) {
			const { resolver } = answering(picked('-x'));
			const ran = await runCaptured(showing(resolver).run, argv, opts);
			expect(ran.stdout).toBe(`-x after ${words}\n`);
		}
	});

	test('a cancel ends the run, exit 0, with nothing printed and nothing planned', async () => {
		const { resolver } = answering(undefined);
		expect(
			await runCaptured(showing(resolver).run, ['notes', 'show'], opts),
		).toEqual({ code: 0, stdout: '', stderr: '' });
	});

	test('a word its value parser refuses is a usage error under the leaf', async () => {
		const { resolver } = answering(picked('x'));
		const nt = showing(resolver);
		expect(await runCaptured(nt.run, ['notes', 'count'], opts)).toEqual(
			await usageError(
				nt.run,
				['notes', 'count'],
				'Expected a valid integer, but got "x".',
				opts,
			),
		);
	});

	test('each is resolved in turn, in key order, through nested objects', async () => {
		const { asked, resolver } = answering(picked('a'), picked('b'));
		const ran = await runCaptured(
			showing(resolver).run,
			['notes', 'pair'],
			opts,
		);
		expect(ran.stdout).toBe('a b\n');
		expect(asked).toEqual([
			{ metavar: 'FIRST', words: ['notes', 'pair'] },
			{ metavar: 'SECOND', words: ['notes', 'pair', 'a'] },
		]);
	});
});

describe("a test context's invocation", () => {
	test('holds no words, and takes a splice', () => {
		const { invocation } = testContext('/');
		expect(invocation.words).toEqual([]);
		invocation.splice(0, ['a'], true);
		expect(invocation.words).toEqual(['a']);
	});
});
