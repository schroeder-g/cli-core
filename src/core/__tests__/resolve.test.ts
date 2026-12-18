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
	capture,
	drive,
	globalSteps,
	hermetic,
	open,
	runCaptured,
	shown,
	stdin,
	testContext,
	usageError,
} from '../../testing/index.ts';
import type { Captured } from '../../testing/index.ts';
import type {
	Context,
	Invocation,
	Planner,
	Resolution,
	Resolver,
	Screen,
	Wanted,
} from '../command.ts';
import { appended, operandSpliced } from '../../index.ts';
import { Refusal } from '../errors.ts';
import { Exit } from '../exit.ts';
import { programs } from './programs.ts';
import type { ProgramSpec } from '../spec.ts';
import { config } from './fixture.ts';

/** An action that writes nothing. */
const DONE = { readOnly: true, run: () => 0 } as const;

const { leaf, group, program } = programs(config).over();

const opts = { load: hermetic(config) };

type Answer = Resolution | undefined | ((ctx: Context) => Resolution);

/**
 * A resolver answering `answers` in turn, a function's over the run's
 * context, the wants it was asked kept.
 */
const answering = (...answers: Answer[]) => {
	const asked: Wanted[] = [];

	const resolver: Resolver = async (ctx, wanted) => {
		asked.push({ ...wanted, words: [...wanted.words] });
		const answer = answers.shift();
		return typeof answer === 'function' ? answer(ctx) : answer;
	};

	return { asked, resolver };
};

const picked = (word: string): Resolution => ({
	word,
	completes: true,
});

/**
 * `nt notes show [NAME] [--loud]`, `show` writing what it got, the
 * notes group opening `screen`.
 */
const showing = (
	resolver: Resolver,
	{
		screen,
		...spec
	}: Pick<ProgramSpec<Context, unknown>, 'completed'> & {
		readonly screen?: Screen;
	} = {},
) =>
	program({
		name: 'nt',
		...spec,
		commands: [
			group({
				name: 'notes',
				description: 'Keep notes.',
				screen,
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

describe('the completed line', () => {
	test('is written once to stderr, before the run writes, when a resolver picked', async () => {
		const { resolver } = answering(picked('a'));
		expect(
			await runCaptured(showing(resolver).run, ['notes', 'show'], opts),
		).toEqual({
			code: 0,
			stdout: 'a after notes show a\n',
			stderr: '→ nt notes show a\n',
		});
	});

	test('is not written for a word inferred', async () => {
		const { resolver } = answering({ word: 'a', completes: false });
		const ran = await runCaptured(
			showing(resolver).run,
			['notes', 'show'],
			opts,
		);
		expect(ran.stdout).toBe('a after notes show a\n');
		expect(ran.stderr).toBe('');
	});

	test('is one line for a run two picks completed', async () => {
		const { resolver } = answering(picked('a'), picked('-b'));
		const ran = await runCaptured(
			showing(resolver).run,
			['notes', 'pair'],
			opts,
		);
		expect(ran.stderr).toBe('→ nt notes pair a -- -b\n');
	});

	test('comes before a line a later resolver writes through the context', async () => {
		const { resolver } = answering(picked('a'), ctx => {
			ctx.err('b, from the branch');
			return { word: 'b', completes: false };
		});
		const ran = await runCaptured(
			showing(resolver).run,
			['notes', 'pair'],
			opts,
		);
		expect(ran.stderr).toBe('→ nt notes pair a\nb, from the branch\n');
	});

	test('comes before a refusal after a pick', async () => {
		const { resolver } = answering(picked('a'), () => {
			throw new Refusal('which second: none');
		});
		expect(
			await runCaptured(showing(resolver).run, ['notes', 'pair'], opts),
		).toEqual({
			code: 2,
			stdout: '',
			stderr: '→ nt notes pair a\nerror: which second: none\n',
		});
	});

	test('is never written for a run cancelled after a pick', async () => {
		const { resolver } = answering(picked('a'), undefined);
		expect(
			await runCaptured(showing(resolver).run, ['notes', 'pair'], opts),
		).toEqual({ code: 0, stdout: '', stderr: '' });
	});

	test('is not written again for a pick after it printed', async () => {
		const nt = holding(answering(picked('a')).resolver, (name, ctx) => {
			ctx.out(`${name} first`);
			pickedInPlanner(ctx, 'b');
			ctx.out(`${name} second`);
			return DONE;
		});
		expect(await interleaved(nt, ['hold'])).toEqual({
			code: 0,
			text: '→ nt hold a\na first\na second\n',
		});
	});

	test('is written for a dry run whose action describes nothing', async () => {
		const nt = holding(answering(picked('a')).resolver, () => ({
			describe: () => [],
			run: () => 0,
		}));
		expect(await interleaved(nt, ['--dry-run', 'hold'])).toEqual({
			code: 0,
			text: '→ nt --dry-run hold a\n',
		});
	});

	test("is the spec's completed where it restyles it", async () => {
		const { resolver } = answering(picked('a'));
		const ran = await runCaptured(
			showing(resolver, {
				completed: words => `ran: ${words.join(' ')}`,
			}).run,
			['notes', 'show'],
			opts,
		);
		expect(ran.stderr).toBe('ran: notes show a\n');
	});

	test('announces a run a screen starts again, help and all, with the globals carried over', async () => {
		for (const [argv, line] of [
			[['notes', 'show', 'x'], '→ nt -q notes show x\n'],
			[['notes', 'show', '--help'], '→ nt -q notes show --help\n'],
		] as const) {
			const { resolver } = answering();
			const ran = await runCaptured(
				showing(resolver, {
					screen: (ctx, running) => running.run(argv),
				}).run,
				['-q', 'notes'],
				opts,
				{ tty: true },
			);
			expect(ran.stderr).toBe(line);
		}
	});
});

/**
 * `nt hold [NAME]`, NAME resolved by `resolver`, `planned` planning
 * over the word it got; `--json` a global, `spec` the rest.
 */
const holding = (
	resolver: Resolver,
	planned: Planner<string>,
	spec: Pick<ProgramSpec<Context, unknown>, 'refusal'> = {},
) =>
	program({
		name: 'nt',
		...spec,
		globals: { json: true },
		commands: [
			leaf({
				name: 'hold',
				description: 'Hold a line.',
				args: object({
					name: resolvedArgument(string({ metavar: 'NAME' }), {
						metavar: 'NAME',
						description: [],
						resolver,
					}),
				}),
				plan: ({ name }, ctx) => planned(name, ctx),
			}),
		],
		session: () => ({ context: base => base }),
	});

/**
 * `nt`'s run of `argv` with stdout and stderr one stream, `both`, so
 * its text keeps the order of the two; stdin holds `lines`.
 */
const interleaved = async (
	nt: ReturnType<typeof holding>,
	argv: readonly string[],
	{
		lines = [],
		both = capture(),
	}: {
		readonly lines?: readonly string[];
		readonly both?: Captured;
	} = {},
) => {
	const code = await nt.run(argv, {
		...opts,
		stdin: stdin({ tty: false, lines }),
		stdout: both,
		stderr: both,
	});
	return { code, text: both.text() };
};

/** The word the planner picks itself, spliced after every word. */
const pickedInPlanner = (ctx: Context, word: string) =>
	ctx.invocation.splice(ctx.invocation.words.length, [word], true);

describe('one completed line holds every pick', () => {
	test("a pick in the planner joins the resolver's, the line written before the first output", async () => {
		const { resolver } = answering(picked('a'));
		const nt = holding(resolver, (name, ctx) => {
			pickedInPlanner(ctx, 'b');
			ctx.out(`${name} planned`);
			return DONE;
		});
		expect(await interleaved(nt, ['hold'])).toEqual({
			code: 0,
			text: '→ nt hold a b\na planned\n',
		});
	});

	test('a pick after the first output prints its line at the next one', async () => {
		const nt = holding(answering().resolver, (name, ctx) => {
			ctx.err('first');
			pickedInPlanner(ctx, 'b');
			ctx.out(`${name} second`);
			return DONE;
		});
		expect(await interleaved(nt, ['hold', 'x'])).toEqual({
			code: 0,
			text: 'first\n→ nt hold x b\nx second\n',
		});
	});
});

describe('the completed line precedes a prompt', () => {
	test("a resolver's pick, then the question, the line once", async () => {
		const nt = holding(answering(picked('a')).resolver, () => ({
			readOnly: true,
			run: async ctx => {
				ctx.out(`hi ${await ctx.prompt('name? ')}`);
				return 0;
			},
		}));
		expect(await interleaved(nt, ['hold'], { lines: ['bob'] })).toEqual(
			{
				code: 0,
				text: '→ nt hold a\nname? hi bob\n',
			},
		);
	});

	test("the planner's pick, then the question it asks", async () => {
		const nt = holding(answering().resolver, async (name, ctx) => {
			pickedInPlanner(ctx, 'b');
			const answer = await ctx.prompt('name? ');
			return {
				readOnly: true,
				run: inner => {
					inner.out(`${name} ${answer}`);
					return 0;
				},
			};
		});
		expect(
			await interleaved(nt, ['hold', 'x'], { lines: ['bob'] }),
		).toEqual({ code: 0, text: '→ nt hold x b\nname? x bob\n' });
	});
});

describe('the completed line precedes a refusal', () => {
	/** `nt hold`, its resolver picking `a`, its planner refusing. */
	const refusing = (
		spec?: Pick<ProgramSpec<Context, unknown>, 'refusal'>,
	) =>
		holding(
			answering(picked('a')).resolver,
			() => {
				throw new Refusal('nothing to hold');
			},
			spec,
		);

	test("the planner's refusal, after a pick", async () => {
		expect(await runCaptured(refusing().run, ['hold'], opts)).toEqual({
			code: 2,
			stdout: '',
			stderr: '→ nt hold a\nerror: nothing to hold\n',
		});
	});

	test("under --json, stdout the refusal's document alone", async () => {
		const ran = await runCaptured(
			refusing().run,
			['--json', 'hold'],
			opts,
		);
		expect(ran.code).toBe(2);
		expect(ran.stderr).toBe(
			'→ nt --json hold a\nerror: nothing to hold\n',
		);
		expect(JSON.parse(ran.stdout)).toMatchObject({
			error: 'nothing to hold',
		});
	});

	// A hook writes past the writers, so the run flushes before it.
	test('under a refusal hook that writes to the run itself, or nothing', async () => {
		for (const [refusal, text] of [
			[
				(report, _write, run) =>
					run.stderr.write(`raw: ${report.message}\n`),
				'→ nt hold a\nraw: nothing to hold\n',
			],
			[() => {}, '→ nt hold a\n'],
		] as const satisfies readonly (readonly [
			ProgramSpec<Context, unknown>['refusal'],
			string,
		])[]) {
			expect(
				await interleaved(refusing({ refusal }), ['hold']),
			).toEqual({ code: 2, text });
		}
	});
});

describe("the completed line precedes a plan's steps", () => {
	// Quiet, so no step's log line flushes it first.
	test.each([
		[
			'a pick by its resolver',
			[picked('a')],
			[],
			['-q', 'hold'],
			'→ nt -q hold a\na step\n',
		],
		[
			'a pick in its planner',
			[],
			['b'],
			['-q', 'hold', 'x'],
			'→ nt -q hold x b\nx step\n',
		],
	] as const)('%s', async (_, answers, picks, argv, text) => {
		const nt = holding(answering(...answers).resolver, (got, ctx) => {
			for (const word of picks) pickedInPlanner(ctx, word);
			return {
				steps: [
					{ title: 'Say it', cwd: '.', argv: ['echo', `${got} step`] },
				],
			};
		});
		expect(await interleaved(nt, argv)).toEqual({ code: 0, text });
	});
});

describe("the completed line prints at the action's end", () => {
	test.each([
		[
			'that writes nothing, the line once, after it ran',
			(): number => 0,
			0,
			'',
		],
		[
			'that throws, the line before its error',
			(): number => {
				throw new Error('broke');
			},
			1,
			'error: broke\n',
		],
	] as const)('an action %s', async (_, ends, code, after) => {
		const both = capture();
		let during: string | undefined;
		const nt = holding(answering(picked('a')).resolver, () => ({
			readOnly: true,
			run: (): number => {
				during = both.text();
				return ends();
			},
		}));
		expect(await interleaved(nt, ['hold'], { both })).toEqual({
			code,
			text: `→ nt hold a\n${after}`,
		});
		expect(during).toBe('');
	});
});

describe('flush writes the pending line before a raw write', () => {
	test('once, a second flush writing nothing', async () => {
		const nt = holding(answering(picked('a')).resolver, () => ({
			readOnly: true,
			run: ctx => {
				ctx.invocation.flush();
				ctx.stderr.write('raw\n');
				ctx.invocation.flush();
				return 0;
			},
		}));
		expect(await interleaved(nt, ['hold'])).toEqual({
			code: 0,
			text: '→ nt hold a\nraw\n',
		});
	});
});

describe('a run nothing completed prints no line', () => {
	test('for a word inferred', async () => {
		const nt = holding(
			answering({ word: 'a', completes: false }).resolver,
			(name, ctx) => {
				ctx.out(`${name} held`);
				return DONE;
			},
		);
		expect(await interleaved(nt, ['hold'])).toEqual({
			code: 0,
			text: 'a held\n',
		});
	});

	test('for a pick its planner or its action then cancels', async () => {
		const cancel = () => {
			throw new Exit(0);
		};

		const cancels: Planner<string>[] = [
			cancel,
			() => ({ readOnly: true, run: cancel }),
		];
		for (const planned of cancels) {
			const nt = holding(answering(picked('a')).resolver, planned);
			expect(await interleaved(nt, ['hold'])).toEqual({
				code: 0,
				text: '',
			});
		}
	});
});

describe('a run the builder assembled', () => {
	test('writes no line for its words, and one for a word picked after them', async () => {
		const { resolver } = answering(picked('a'));
		const built = await drive(
			open((stdin, stderr) =>
				showing(resolver).run(['i', 'notes'], {
					...opts,
					stdin,
					stdout: stderr,
					stderr,
				}),
			),
			[
				shown('❯ show', '\r'),
				shown('--loud', '\r'),
				shown('NAME', '\r'),
				...globalSteps(),
			],
			{ timeoutMs: 2000 },
		);
		expect(built.result).toBe(0);
		expect(built.screen).toEndWith(
			'→ nt notes show a\na after notes show a\n',
		);
	});
});

describe("a test context's invocation", () => {
	test('holds no words, and takes a splice', () => {
		const { invocation } = testContext('/');
		expect(invocation.words).toEqual([]);
		invocation.splice(0, ['a'], true);
		expect(invocation.words).toEqual(['a']);
	});

	test('places no leaf and no operand, its leaf after every word', () => {
		const { invocation } = testContext('/');
		expect(invocation.leafAt).toBe(0);
		expect(invocation.operands).toEqual([]);
		invocation.splice(0, ['a', 'b'], false);
		expect(invocation.leafAt).toBe(2);
		expect(invocation.operands).toEqual([]);
	});
});

/** Where the invocation places the leaf and its operands, as read now. */
const placesOf = ({ leafAt, operands }: Invocation) => ({
	leafAt,
	operands,
});

/**
 * `nt book [BOOK] page [PAGE] show [--x]`, `show`'s planner handing the
 * invocation to `planned` and `book`'s operand resolved by `resolve`;
 * `page`'s screen and the program's hand it to `opened`.
 */
const paging = ({
	planned = () => {},
	resolve,
	opened = () => {},
}: {
	readonly planned?: (invocation: Invocation) => void;
	readonly resolve?: Resolver;
	readonly opened?: (invocation: Invocation) => void;
}) => {
	const root = programs(config).over();
	const inner = programs(config).over();

	const screen = (ctx: Context) => {
		opened(ctx.invocation);
		return 0;
	};

	return root.program({
		name: 'nt',
		screen,
		commands: [
			root.operandGroup({
				name: 'book',
				description: 'Read one book.',
				operand: { metavar: 'BOOK', value: string(), resolve },
				commands: [
					inner.operandGroup({
						name: 'page',
						description: 'Read one page.',
						operand: { metavar: 'PAGE', value: string() },
						commands: [
							inner.leaf({
								name: 'show',
								description: 'Show it.',
								args: object({ x: optional(option('--x')) }),
								plan: (_, ctx) => {
									planned(ctx.invocation);
									return { readOnly: true, run: () => 0 };
								},
							}),
						],
						over: ctx => ctx,
						screen,
					}),
				],
				over: ctx => ctx,
			}),
		],
		session: () => ({ context: base => base }),
	});
};

describe('the invocation places the leaf and its operands', () => {
	const placed = async (argv: readonly string[]) => {
		const seen: unknown[] = [];
		const ran = await runCaptured(
			paging({ planned: invocation => seen.push(placesOf(invocation)) })
				.run,
			[...argv],
			opts,
		);
		expect(ran).toEqual({ code: 0, stdout: '', stderr: '' });
		return seen;
	};

	test('past the options and a quoting --, in the words as typed', async () => {
		expect(
			await placed([
				'book',
				'alpha',
				'page',
				'--',
				'-p2',
				'show',
				'--x',
			]),
		).toEqual([
			{
				leafAt: 6,
				operands: [
					{ group: ['book'], word: 'alpha', at: 1 },
					{ group: ['book', 'page'], word: '-p2', at: 4 },
				],
			},
		]);
	});

	test('each index one further behind an option ahead of them', async () => {
		const words = ['book', 'alpha', 'page', 'p2', 'show'];
		const [bare] = await placed(words);
		expect(bare).toEqual({
			leafAt: 5,
			operands: [
				{ group: ['book'], word: 'alpha', at: 1 },
				{ group: ['book', 'page'], word: 'p2', at: 3 },
			],
		});
		expect(await placed(['-q', ...words])).toEqual([
			{
				leafAt: 6,
				operands: [
					{ group: ['book'], word: 'alpha', at: 2 },
					{ group: ['book', 'page'], word: 'p2', at: 4 },
				],
			},
		]);
	});

	test("an operand left out with no word, where it goes after its group's name", async () => {
		expect(await placed(['book', 'page', 'p2', 'show'])).toEqual([
			{
				leafAt: 4,
				operands: [
					{ group: ['book'], word: undefined, at: 1 },
					{ group: ['book', 'page'], word: 'p2', at: 2 },
				],
			},
		]);
	});
});

describe("a screen's invocation places what its words reach", () => {
	const opened = async (argv: readonly string[]) => {
		const seen: unknown[] = [];
		const ran = await runCaptured(
			paging({ opened: invocation => seen.push(placesOf(invocation)) })
				.run,
			[...argv],
			opts,
			{ tty: true },
		);
		expect(ran.code).toBe(0);
		return seen;
	};

	test("a group's screen past its typed operand: its leaf after the group's name", async () => {
		expect(await opened(['book', 'alpha', 'page', 'p2'])).toEqual([
			{
				leafAt: 3,
				operands: [
					{ group: ['book'], word: 'alpha', at: 1 },
					{ group: ['book', 'page'], word: 'p2', at: 3 },
				],
			},
		]);
	});

	test("the program's screen over globals alone: its leaf after every word", async () => {
		expect(await opened(['-q'])).toEqual([{ leafAt: 1, operands: [] }]);
	});
});

describe("a splice keeps the invocation's positions current", () => {
	test('at the outer operand, which reads the word, the leaf and the inner operand one further', async () => {
		const seen: unknown[] = [];

		const kept = (invocation: Invocation) =>
			seen.push({
				words: invocation.words.join(' '),
				...placesOf(invocation),
			});

		const ran = await runCaptured(
			paging({
				planned: invocation => {
					kept(invocation);
					const [book] = invocation.operands;
					invocation.splice(book?.at ?? -1, ['alpha'], true);
					kept(invocation);
					invocation.splice(invocation.words.length, ['--x'], false);
					kept(invocation);
				},
			}).run,
			['book', 'page', 'p2', 'show'],
			opts,
		);
		expect(ran.code).toBe(0);
		const operands = [
			{ group: ['book'], word: 'alpha', at: 1 },
			{ group: ['book', 'page'], word: 'p2', at: 3 },
		];
		expect(seen).toEqual([
			{
				words: 'book page p2 show',
				leafAt: 4,
				operands: [
					{ group: ['book'], word: undefined, at: 1 },
					{ group: ['book', 'page'], word: 'p2', at: 2 },
				],
			},
			{ words: 'book alpha page p2 show', leafAt: 5, operands },
			{ words: 'book alpha page p2 show --x', leafAt: 5, operands },
		]);
	});

	test('a word starting with - spliced behind a --, each later position two further', async () => {
		const seen: unknown[] = [];
		const { resolver } = answering(picked('-b'));
		const ran = await runCaptured(
			paging({
				planned: invocation => seen.push(placesOf(invocation)),
				resolve: resolver,
			}).run,
			['book', 'page', 'p2', 'show'],
			opts,
		);
		expect(seen).toEqual([
			{
				leafAt: 6,
				operands: [
					{ group: ['book'], word: '-b', at: 2 },
					{ group: ['book', 'page'], word: 'p2', at: 4 },
				],
			},
		]);
		expect(ran.stderr).toBe('→ nt book -- -b page p2 show\n');
	});
});

describe('the splices a planner makes as a resolver does', () => {
	/** The words after `splice` as `show` plans, and what the run wrote. */
	const spliced = async (
		argv: readonly string[],
		splice: (invocation: Invocation) => void,
	) => {
		let words = '';
		const ran = await runCaptured(
			paging({
				planned: invocation => {
					splice(invocation);
					words = invocation.words.join(' ');
				},
			}).run,
			[...argv],
			opts,
		);
		return { words, stderr: ran.stderr };
	};

	test("operandSpliced puts the word where the group's missing operand goes, behind a -- where it starts with -", async () => {
		expect(
			await spliced(['book', 'page', 'p2', 'show'], invocation =>
				operandSpliced(invocation, 'book', picked('alpha')),
			),
		).toEqual({
			words: 'book alpha page p2 show',
			stderr: '→ nt book alpha page p2 show\n',
		});
		expect(
			await spliced(['book', 'page', 'p2', 'show'], invocation =>
				operandSpliced(invocation, 'book', picked('-b')),
			),
		).toEqual({
			words: 'book -- -b page p2 show',
			stderr: '→ nt book -- -b page p2 show\n',
		});
	});

	test('operandSpliced puts the word after every word where no operand of the group is missing', async () => {
		expect(
			await spliced(
				['book', 'alpha', 'page', 'p2', 'show'],
				invocation =>
					operandSpliced(invocation, 'book', picked('beta')),
			),
		).toEqual({
			words: 'book alpha page p2 show beta',
			stderr: '→ nt book alpha page p2 show beta\n',
		});
	});

	test('appended puts the word after every word, behind a -- unless one ends the options, completing the line as asked', async () => {
		expect(
			await spliced(
				['book', 'alpha', 'page', 'p2', 'show'],
				invocation => appended(invocation, picked('-x')),
			),
		).toEqual({
			words: 'book alpha page p2 show -- -x',
			stderr: '→ nt book alpha page p2 show -- -x\n',
		});
		expect(
			await spliced(
				['book', 'alpha', 'page', 'p2', 'show', '--'],
				invocation =>
					appended(invocation, { word: '-x', completes: false }),
			),
		).toEqual({ words: 'book alpha page p2 show -- -x', stderr: '' });
	});
});
