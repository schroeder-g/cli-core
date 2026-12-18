import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { argument } from '@optique/core/primitives';

import { object, option, optional, string } from '../../args/index.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import type { Context, Operand } from '../command.ts';
import { Refusal } from '../errors.ts';
import { log } from '../logging.ts';
import { programs } from './programs.ts';
import type {
	Routed,
	Fallback,
	Looked,
	OperandSite,
	RunProgramOptions,
} from '../spec.ts';
import type { Surroundings } from '../surroundings.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

interface RunContext extends Context {
	readonly greeting: string;
}

interface SpecContext extends RunContext {
	readonly spec: Operand<string>;
}

interface PageContext extends SpecContext {
	readonly page: string;
}

/** What each word looks up to; any other is none. */
const LOOKED: Readonly<Record<string, Looked<string>>> = {
	alpha: { words: ['alpha'] },
	'alpha@T02': { words: ['alpha', 'task', 'T02'] },
	// A shorthand whose meaning reads its next word, `alpha@p2 show`.
	'alpha@p2': {
		words: ['alpha', 'page', 'p2', 'show'],
		consumesNext: true,
	},
	'alpha~p2': { words: ['alpha', 'page', 'p2'] },
	criteria: { words: ['criteria'] },
	claimed: { words: ['claim'] },
	dashed: { words: ['-dashed'] },
	closed: { unread: 'the server is closed' },
};

/** Each lookup asked: its word, its site and the run's greeting. */
const lookups: unknown[] = [];

/** Each completion asked: its word, and whether it had a deadline. */
const completions: unknown[] = [];

/**
 * Each completion asked: its word, the next word and whether it is
 * quoted.
 */
const nexts: unknown[] = [];

const FALLBACK: Fallback<RunContext, string> = {
	group: 'spec',
	lookup: (word: string, ctx: RunContext, site: OperandSite) => {
		lookups.push({ word, site, greeting: ctx.greeting });
		if (word === 'refusing')
			throw new Refusal('two specs match refusing');
		return LOOKED[word] ?? { none: true };
	},
	explain: (note, { env }) =>
		`! ${JSON.stringify(note)}${env.FX_MARK === undefined ? '' : ' marked'}`,
	complete: (
		word: string,
		around: Surroundings,
		_run,
		next,
		nextQuoted,
	) => {
		completions.push({
			word,
			deadline: Number.isFinite(around.deadline),
		});
		nexts.push({ word, next, nextQuoted });
		if (word === 'alpha@p2')
			return {
				words: ['alpha', 'page', 'p2', 'show'],
				consumesNext: true,
			};
		if (word === 'alpha~p2') return ['alpha', 'page', 'p2'];
		return word === 'alpha' ? ['alpha'] : undefined;
	},
};

/** What `routed.screens` held for each argv `words` was handed. */
const views: boolean[] = [];

const dir = mkdtempSync(join(tmpdir(), 'fallback-'));
const configFile = join(dir, 'config.toml');
writeFileSync(configFile, 'greeting = "from the file"\n');

afterAll(() => rmSync(dir, { recursive: true, force: true }));

beforeEach(() => {
	lookups.length = 0;
	completions.length = 0;
	nexts.length = 0;
	views.length = 0;
});

/** How `fallbackProgram` builds beside its group being routed. */
interface Built {
	/** Leave the fallback out. */
	readonly bare?: boolean;
	/** Record each `routed.screens` a `words` hook is handed. */
	readonly viewed?: boolean;
}

/**
 * `fx spec [SPEC] (show [ID] | status | task [TASK] (claim --owner |
 * log) | page [PAGE] show [ID] [--x] | notes|criteria add)`, `show` its
 * alone verb and a screen at it, beside `init` and `other`; `spec` a
 * route when `routed`, and the fallback over it unless `bare`.
 */
function fallbackProgram(
	routed: boolean,
	{ bare = false, viewed = false }: Built = {},
) {
	const root = programs(config).over<RunContext>();
	const specs = programs(config).over<SpecContext>();
	const pages = programs(config).over<PageContext>();

	// Under FX_LOGS, what tells the level and the config a run read.
	const logged = (ctx: RunContext) => {
		if (ctx.env.FX_LOGS === undefined) return;
		log.warning('greeting {greeting}', { greeting: ctx.greeting });
		log.debug('at debug');
	};

	const seen =
		(own: Record<string, unknown> = {}) =>
		(ctx: SpecContext) => {
			logged(ctx);
			ctx.out(JSON.stringify({ spec: ctx.spec, ...own }));
			return 0;
		};

	const spec = root.operandGroup({
		name: 'spec',
		description: 'Read one spec.',
		operand: { metavar: 'SPEC', value: string({ metavar: 'SPEC' }) },
		commands: [
			specs.leaf({
				name: 'show',
				description: 'Show it.',
				args: object({
					id: optional(argument(string({ metavar: 'ID' }))),
				}),
				plan: ({ id }) => ({ readOnly: true, run: seen({ id }) }),
			}),
			specs.leaf({
				name: 'status',
				description: 'Its status.',
				plan: () => ({ readOnly: true, run: seen() }),
			}),
			specs.operandGroup({
				name: 'task',
				description: 'Work on one task.',
				operand: {
					metavar: 'TASK',
					value: string({ metavar: 'TASK' }),
				},
				commands: [
					specs.leaf({
						name: 'claim',
						description: 'Claim it.',
						args: object({
							owner: option('--owner', string({ metavar: 'OWNER' })),
						}),
						plan: ({ owner }) => ({
							readOnly: true,
							run: ctx => {
								ctx.out(`claim ${ctx.spec.word} ${owner}`);
								return 0;
							},
						}),
					}),
				],
				over: ctx => ctx,
			}),
			specs.operandGroup({
				name: 'page',
				description: 'Read one page.',
				operand: {
					metavar: 'PAGE',
					value: string({ metavar: 'PAGE' }),
				},
				commands: [
					pages.leaf({
						name: 'show',
						description: 'Show the page.',
						args: object({
							id: optional(argument(string({ metavar: 'ID' }))),
							x: option('--x'),
						}),
						plan: ({ id, x }) => ({
							readOnly: true,
							run: ctx => {
								logged(ctx);
								ctx.out(
									JSON.stringify({
										spec: ctx.spec,
										page: ctx.page,
										id,
										x,
									}),
								);
								return 0;
							},
						}),
					}),
				],
				over: (ctx, typed) => ({ ...ctx, page: typed.word ?? '' }),
			}),
			specs.group({
				name: 'notes',
				description: 'Its notes.',
				aliases: ['criteria'],
				commands: [
					specs.leaf({
						name: 'add',
						description: 'Add one.',
						plan: () => ({ steps: [] }),
					}),
				],
			}),
		],
		over: (ctx, typed) => ({ ...ctx, spec: typed }),
		alone: 'show',
		screen: ctx => {
			logged(ctx);
			ctx.out(`screen ${ctx.spec.word}`);
			return 0;
		},
	});
	return root.program({
		name: 'fx',
		globals: { json: true },
		commands: [
			routed
				? {
						name: 'spec',
						description: 'Read one spec.',
						group: {
							operand: { metavar: 'SPEC' },
							whole: () => spec,
							members: [
								{ name: 'show', description: 'Show it.' },
								{ name: 'status', description: 'Its status.' },
								{ name: 'task', description: 'Work on one task.' },
								{ name: 'page', description: 'Read one page.' },
								{
									name: 'notes',
									description: 'Its notes.',
									aliases: ['criteria'],
								},
							],
						},
					}
				: spec,
			root.leaf({
				name: 'init',
				description: 'Set it up.',
				plan: () => ({
					readOnly: true,
					run: ctx => {
						ctx.out('init');
						return 0;
					},
				}),
			}),
			root.group({
				name: 'other',
				description: 'Something else.',
				commands: [
					root.leaf({
						name: 'go',
						description: 'Go.',
						plan: () => ({ steps: [] }),
					}),
				],
			}),
		],
		session: ({ config: read }) => ({
			context: base => {
				if (base.env.FX_OUTSIDE !== undefined)
					throw new Refusal('no checkout encloses it');
				return { ...base, greeting: read().greeting };
			},
		}),
		...(bare ? {} : { fallback: FALLBACK }),
		...(viewed
			? {
					words: (
						argv: readonly string[],
						_run: unknown,
						{ screens }: Routed,
					) => {
						views.push(screens);
						return argv;
					},
				}
			: {}),
	});
}

type Options = RunProgramOptions<RunContext, FixtureConfig>;

describe.each([false, true])(
	'a root fallback, its group routed: %p',
	routed => {
		const fx = fallbackProgram(routed);
		const plain = fallbackProgram(routed, { bare: true });

		const run = (
			argv: readonly string[],
			opts: Options = {},
			tty = false,
		) =>
			runCaptured(
				fx.run,
				argv,
				{ load: hermetic(config), ...opts },
				{ tty },
			);

		const runPlain = (argv: readonly string[], opts: Options = {}) =>
			runCaptured(plain.run, argv, { load: hermetic(config), ...opts });

		/** What the program without the fallback prints, a note after it. */
		const noted = async (
			argv: readonly string[],
			note: unknown,
			opts: Options = {},
		) => {
			const ran = await runPlain(argv, opts);
			expect(ran.code).toBe(2);
			return {
				...ran,
				stderr: `${ran.stderr}! ${JSON.stringify(note)}\n`,
			};
		};

		const site = (
			purpose: OperandSite['purpose'],
			next?: string,
			nextQuoted = false,
		): OperandSite => ({
			next,
			nextQuoted,
			purpose,
			onTerminal: false,
			screens: false,
		});

		test('routes a word the lookup answers to the group, then its alone verb, as the long form runs', async () => {
			expect(await run(['alpha'])).toEqual(
				await run(['spec', 'alpha']),
			);
			expect(await run(['alpha'])).toEqual({
				code: 0,
				stdout: '{"spec":{"word":"alpha","value":"alpha"}}\n',
				stderr: '',
			});
			expect(lookups).toEqual([
				{ word: 'alpha', site: site('run'), greeting: 'hello' },
				{ word: 'alpha', site: site('run'), greeting: 'hello' },
			]);
		});

		test('opens the group screen past the word on a terminal', async () => {
			expect(
				await run(['alpha'], { env: { NO_COLOR: '1' } }, true),
			).toEqual({ code: 0, stdout: 'screen alpha\n', stderr: '' });
			expect(lookups).toEqual([
				{
					word: 'alpha',
					site: {
						next: undefined,
						nextQuoted: false,
						purpose: 'run',
						onTerminal: true,
						screens: true,
					},
					greeting: 'hello',
				},
			]);
		});

		test('puts the words the lookup answers after the group name, the first behind a -- where it names a verb or starts with -', async () => {
			expect(
				await run(['alpha@T02', 'claim', '--owner', 'al']),
			).toEqual({ code: 0, stdout: 'claim alpha al\n', stderr: '' });
			expect(lookups).toEqual([
				{
					word: 'alpha@T02',
					site: site('run', 'claim'),
					greeting: 'hello',
				},
			]);
			expect(await run(['criteria', 'show'])).toEqual(
				await run(['spec', '--', 'criteria', 'show']),
			);
			expect(await run(['dashed', 'show'])).toEqual({
				code: 0,
				stdout: '{"spec":{"word":"-dashed","value":"-dashed"}}\n',
				stderr: '',
			});
		});

		test("routes a help flag, the builder's words and the globals the same", async () => {
			expect(await run(['alpha', '--help'])).toEqual(
				await run(['spec', 'alpha', '--help']),
			);
			expect(await run(['alpha', 'show', '--help'])).toEqual(
				await run(['spec', 'alpha', 'show', '--help']),
			);
			expect(await run(['-q', 'alpha', 'status'])).toEqual(
				await run(['-q', 'spec', 'alpha', 'status']),
			);
			expect(lookups).toContainEqual({
				word: 'alpha',
				site: site('help'),
				greeting: 'hello',
			});
			expect(lookups).toContainEqual({
				word: 'alpha',
				site: site('help', 'show'),
				greeting: 'hello',
			});
		});

		test('help finds by word a word the lookup would answer, and looks nothing up', async () => {
			for (const argv of [
				['help', 'alpha'],
				['help', 'closed'],
				['help', 'claim'],
			])
				expect(await run(argv)).toEqual(await runPlain(argv));
			expect(await run(['help', 'claim'])).toEqual({
				code: 0,
				stdout: 'fx spec <SPEC> task <TASK> claim  Claim it.\n',
				stderr: '',
			});
			expect((await run(['help', 'alpha'])).stderr).toBe(
				'error: no command matches alpha\nTry: fx help --all\n',
			);
			expect(lookups).toEqual([]);
			expect(await run(['alpha', '--help'])).toEqual(
				await run(['spec', 'alpha', '--help']),
			);
			expect(lookups).toHaveLength(1);
		});

		test('keeps as the operand a word the lookup answers that names a leaf below the group', async () => {
			expect(await run(['claimed'])).toEqual(
				await run(['spec', '--', 'claim']),
			);
			expect(await run(['claimed'])).toEqual({
				code: 0,
				stdout: '{"spec":{"word":"claim","value":"claim"}}\n',
				stderr: '',
			});
			expect(await run(['claimed', '--help', '--json'])).toEqual(
				await run(['help', 'spec', '--json']),
			);
		});

		test("reads --config, -q and -v typed past a quoted operand, on a terminal's screen as off one, and none past a -- the run typed", async () => {
			const env = { NO_COLOR: '1', FX_LOGS: '1' };
			const shown = '{"spec":{"word":"claim","value":"claim"}}\n';

			const ran = (argv: readonly string[], tty = false) =>
				run(argv, { env }, tty);

			// What a route's load logs at debug, before any screen opens.
			const loading = (tty: boolean) =>
				routed ? 'debug: loading spec\n'.repeat(tty ? 1 : 2) : '';

			for (const tty of [false, true])
				for (const lead of [['claimed'], ['spec', '--', 'claim']]) {
					const stdout = tty ? 'screen claim\n' : shown;
					expect(
						await ran([...lead, '-v', '--config', configFile], tty),
					).toEqual({
						code: 0,
						stdout,
						stderr: `${loading(tty)}warning: greeting from the file\ndebug: at debug\n`,
					});
					expect(
						await ran([...lead, `--config=${configFile}`, '-q'], tty),
					).toEqual({ code: 0, stdout, stderr: '' });
					expect(await ran(lead, tty)).toEqual({
						code: 0,
						stdout,
						stderr: 'warning: greeting hello\n',
					});
				}
			// A run refused past the operand reads its level as typed too.
			for (const lead of [['claimed'], ['spec', '--', 'claim']]) {
				const refused = await ran([...lead, '-v', 'nope']);
				expect(refused.code).toBe(2);
				expect(refused.stderr.startsWith('debug: loading spec\n')).toBe(
					routed,
				);
			}
			// The run's own `--` ends its options: `-q` is the verb's word.
			expect(await ran(['alpha', 'show', '--', '-q'])).toEqual({
				code: 0,
				stdout: '{"spec":{"word":"alpha","value":"alpha"},"id":"-q"}\n',
				stderr: 'warning: greeting hello\n',
			});
		});

		test("builds the lookup's context over the config the run's --config names", async () => {
			await run(['--config', configFile, 'alpha', 'status']);
			await run([`--config=${configFile}`, 'alpha', 'status']);
			expect(lookups).toEqual([
				{
					word: 'alpha',
					site: site('run', 'status'),
					greeting: 'from the file',
				},
				{
					word: 'alpha',
					site: site('run', 'status'),
					greeting: 'from the file',
				},
			]);
		});

		test('looks up no root command, reserved word or name of a verb of its group, nor a word after --', async () => {
			expect(await run(['init'])).toEqual({
				code: 0,
				stdout: 'init\n',
				stderr: '',
			});
			for (const argv of [
				['show', 'alpha'],
				['task', 'show'],
				['--', 'alpha', 'show'],
				['other', 'nope'],
				['help', 'show'],
				['i', 'task'],
			])
				expect(await run(argv)).toEqual(await runPlain(argv));
			expect(lookups).toEqual([]);
		});

		test('keeps the root refusal for a word the lookup finds nothing for, with no note', async () => {
			for (const argv of [['frobnicate'], ['frobnicate', 'show']])
				expect(await run(argv)).toEqual(await runPlain(argv));
			expect(lookups).toHaveLength(2);
		});

		test('notes after the refusal a word it did not look up, and the long form that reads it', async () => {
			expect(await run(['closed', 'show'])).toEqual(
				await noted(['closed', 'show'], {
					kind: 'unread',
					word: 'closed',
					unread: 'the server is closed',
					longForm: ['spec', 'closed', 'show'],
					purpose: 'run',
					screens: false,
				}),
			);
			expect(await run(['closed', '--help'])).toEqual(
				await noted(['closed', '--help'], {
					kind: 'unread',
					word: 'closed',
					unread: 'the server is closed',
					longForm: ['spec', 'closed', '--help'],
					purpose: 'help',
					screens: false,
				}),
			);
			expect(await run(['i', 'closed'])).toEqual(
				await noted(['i', 'closed'], {
					kind: 'unread',
					word: 'closed',
					unread: 'the server is closed',
					longForm: ['i', 'spec', 'closed'],
					purpose: 'builder',
					screens: false,
				}),
			);
		});

		test("notes a context the run refuses as the reason the word was not looked up, its stream's env handed to explain", async () => {
			const env = { FX_OUTSIDE: '1', FX_MARK: '1' };
			const ran = await run(['alpha', 'show'], { env });
			const plainly = await runPlain(['alpha', 'show'], { env });
			expect(ran).toEqual({
				...plainly,
				stderr: `${plainly.stderr}! ${JSON.stringify({
					kind: 'unread',
					word: 'alpha',
					unread: { refused: 'no checkout encloses it' },
					longForm: ['spec', 'alpha', 'show'],
					purpose: 'run',
					screens: false,
				})} marked\n`,
			});
			expect(lookups).toEqual([]);
		});

		test('says in the note whether a screen would open: on a terminal, with no --dry-run and no help flag', async () => {
			const screened = async (argv: readonly string[]) => {
				const { stderr } = await run(
					argv,
					{ env: { NO_COLOR: '1' } },
					true,
				);
				const note = /^! (.*)$/m.exec(stderr)?.[1];
				return note === undefined
					? undefined
					: (JSON.parse(note) as { screens: boolean }).screens;
			};

			expect(await screened(['closed', 'show'])).toBe(true);
			expect(await screened(['--dry-run', 'closed', 'show'])).toBe(
				false,
			);
			expect(await screened(['closed', '--help'])).toBe(false);
		});

		test('notes an option-like word opening the run, which it never looks up, past the globals', async () => {
			for (const argv of [
				['-dash', 'show'],
				['--dry-run', '-dash', 'show'],
			])
				expect(await run(argv)).toEqual(
					await noted(argv, {
						kind: 'option',
						word: '-dash',
						longForm: ['spec', '--', '-dash'],
					}),
				);
			expect(lookups).toEqual([]);
		});

		test('writes the note on stderr alone under --json', async () => {
			const ran = await run(['--json', 'closed', 'show']);
			const plainly = await runPlain(['--json', 'closed', 'show']);
			expect(JSON.parse(ran.stdout)).toHaveProperty('error');
			expect(ran.stdout).toBe(plainly.stdout);
			expect(ran.stderr).toStartWith(plainly.stderr);
			expect(ran.stderr).toEndWith(
				`! ${JSON.stringify({
					kind: 'unread',
					word: 'closed',
					unread: 'the server is closed',
					longForm: ['--json', 'spec', 'closed', 'show'],
					purpose: 'run',
					screens: false,
				})}\n`,
			);
		});

		test("ends the run on the lookup's refusal, as the long form's would", async () => {
			expect(await run(['refusing', 'show'])).toEqual({
				code: 2,
				stdout: '',
				stderr: 'error: two specs match refusing\n',
			});
			const json = await run(['--json', 'refusing', 'show']);
			expect(json.code).toBe(2);
			expect(JSON.parse(json.stdout)).toEqual({
				error: 'two specs match refusing',
			});
		});

		test('completes past a word as the long form, by complete in the request, never the word being completed', async () => {
			expect(await run(['completion', 'zsh', 'alpha', ''])).toEqual(
				await run(['completion', 'zsh', 'spec', 'alpha', '']),
			);
			expect(await run(['completion', 'zsh', 'alp'])).toEqual(
				await runPlain(['completion', 'zsh', 'alp']),
			);
			expect(await run(['completion', 'zsh', 'beta', ''])).toEqual(
				await runPlain(['completion', 'zsh', 'beta', '']),
			);
			expect(completions).toEqual([
				{ word: 'alpha', deadline: true },
				{ word: 'beta', deadline: true },
			]);
			expect(lookups).toEqual([]);
		});

		/** What `page p2 show` prints over spec `alpha`, with `page`'s own. */
		const shown = (page: Record<string, unknown>) =>
			`${JSON.stringify({
				spec: { word: 'alpha', value: 'alpha' },
				page: 'p2',
				...page,
			})}\n`;

		describe('a lookup consumes the word after it', () => {
			test("re-enters with the lookup's words in place of the word and the landed word after it, read once", async () => {
				expect(await run(['alpha@p2', 'show', '--x'])).toEqual(
					await run(['spec', 'alpha', 'page', 'p2', 'show', '--x']),
				);
				expect(await run(['alpha@p2', 'show', '--x'])).toEqual({
					code: 0,
					stdout: shown({ x: true }),
					stderr: '',
				});
				expect(lookups).toContainEqual({
					word: 'alpha@p2',
					site: site('run', 'show'),
					greeting: 'hello',
				});
			});

			test('keeps every other token in its place, a global between the word and the next among them', async () => {
				const env = { FX_LOGS: '1' };
				for (const argv of [
					['alpha@p2', '-q', 'show', 'one'],
					['-q', 'alpha@p2', 'show', '--x', 'one'],
				])
					expect(await run(argv, { env })).toEqual({
						code: 0,
						stdout: shown({ id: 'one', x: argv.includes('--x') }),
						stderr: '',
					});
				expect(
					await run(['alpha@p2', '-v', 'show', 'one'], { env }),
				).toEqual(
					await run(
						['spec', 'alpha', 'page', 'p2', 'show', '-v', 'one'],
						{
							env,
						},
					),
				);
			});
		});

		describe('a lookup consumes a quoted word after it whole', () => {
			test('drops the -- and the word it quotes together', async () => {
				expect(await run(['alpha@p2', '--', 'show', '--x'])).toEqual(
					await run(['alpha@p2', 'show', '--x']),
				);
				// The quoted run's lookup is handed the word, not its `--`.
				expect(lookups[0]).toEqual({
					word: 'alpha@p2',
					site: site('run', 'show', true),
					greeting: 'hello',
				});
			});
		});

		describe('a lookup consumes no word that is absent', () => {
			test("ends the run with a program's error naming the group", async () => {
				for (const argv of [
					['alpha@p2'],
					['alpha@p2', '--x'],
					['alpha@p2', '--'],
				]) {
					const ran = await run(argv);
					expect(ran).toEqual({
						code: 1,
						stdout: '',
						stderr:
							"error: the spec fallback's lookup of alpha@p2 consumes the word after it, and none follows\n",
					});
				}
				expect(lookups).toContainEqual({
					word: 'alpha@p2',
					site: site('run'),
					greeting: 'hello',
				});
			});

			test('keeps every word after the one looked up where the lookup answers its words alone', async () => {
				expect(await run(['alpha~p2', 'show', '--x'])).toEqual(
					await run(['spec', 'alpha', 'page', 'p2', 'show', '--x']),
				);
				expect(await run(['alpha~p2', 'show', 'one'])).toEqual({
					code: 0,
					stdout: shown({ id: 'one', x: false }),
					stderr: '',
				});
			});
		});

		describe('the site says whether the next word is quoted', () => {
			test('a quoted next word reports quoted, a bare one does not, and a trailing -- gives no next word', async () => {
				const cases: [readonly string[], OperandSite][] = [
					[['alpha@p2', '--', 'show'], site('run', 'show', true)],
					[['alpha@p2', 'show'], site('run', 'show')],
					[['alpha@p2', '--'], site('run')],
				];
				for (const [argv, expected] of cases) {
					lookups.length = 0;
					await run(argv);
					expect(lookups).toStrictEqual([
						{ word: 'alpha@p2', site: expected, greeting: 'hello' },
					]);
				}
			});
		});

		describe('the site says whether a screen opens', () => {
			const viewing = fallbackProgram(routed, { viewed: true });

			const seen = async (argv: readonly string[], tty: boolean) => {
				lookups.length = 0;
				views.length = 0;
				await runCaptured(
					viewing.run,
					argv,
					{ load: hermetic(config), env: { NO_COLOR: '1' } },
					{ tty },
				);
				const [looked] = lookups as { site: OperandSite }[];
				return { site: looked?.site.screens, routed: views[0] };
			};

			test('on a terminal and off one, with and without --dry-run, as the routed view says', async () => {
				// Each argv, and whether a screen opens on it on a terminal: a
				// `--dry-run` past the options end is the verb's word.
				const argvs: [readonly string[], boolean][] = [
					[['alpha'], true],
					[['alpha', 'status'], true],
					[['alpha', '--dry-run'], false],
					[['--dry-run', 'alpha', 'status'], false],
					[['alpha', '--help'], false],
					[['alpha', 'show', '--', '--dry-run'], true],
				];
				for (const tty of [false, true])
					for (const [argv, opens] of argvs)
						expect(await seen(argv, tty)).toEqual({
							site: tty && opens,
							routed: tty && opens,
						});
			});
		});

		describe('a completion consumes the word after it', () => {
			test('completes as the long form, the next word read once', async () => {
				const long = await run([
					'completion',
					'zsh',
					'spec',
					'alpha',
					'page',
					'p2',
					'show',
					'--',
				]);
				expect(long.stdout).toContain('--x');
				expect(
					await run(['completion', 'zsh', 'alpha@p2', 'show', '--']),
				).toEqual(long);
				expect(nexts).toStrictEqual([
					{ word: 'alpha@p2', next: 'show', nextQuoted: false },
				]);
				expect(lookups).toEqual([]);
				expect(
					await run(['completion', 'zsh', 'alpha@p2', 'show', '']),
				).toEqual(
					await run([
						'completion',
						'zsh',
						'spec',
						'alpha',
						'page',
						'p2',
						'show',
						'',
					]),
				);
			});

			test('consumes a quoted next word whole, handed the word itself and told a -- quotes it', async () => {
				expect(
					await run([
						'completion',
						'zsh',
						'alpha@p2',
						'--',
						'show',
						'--',
					]),
				).toEqual(
					await run(['completion', 'zsh', 'alpha@p2', 'show', '--']),
				);
				expect(nexts).toStrictEqual([
					{ word: 'alpha@p2', next: 'show', nextQuoted: true },
					{ word: 'alpha@p2', next: 'show', nextQuoted: false },
				]);
			});

			test('hands no next word where it would be the word being completed, and completes nothing under consumesNext', async () => {
				expect(
					await run(['completion', 'zsh', 'alpha@p2', '']),
				).toEqual(
					await runPlain(['completion', 'zsh', 'alpha@p2', '']),
				);
				expect(nexts).toStrictEqual([
					{ word: 'alpha@p2', next: undefined, nextQuoted: false },
				]);
			});

			test('keeps every word after the one looked up where complete answers a bare list', async () => {
				expect(
					await run(['completion', 'zsh', 'alpha~p2', 'show', '--']),
				).toEqual(
					await run([
						'completion',
						'zsh',
						'spec',
						'alpha',
						'page',
						'p2',
						'show',
						'--',
					]),
				);
				expect(nexts).toStrictEqual([
					{ word: 'alpha~p2', next: 'show', nextQuoted: false },
				]);
			});
		});
	},
);

test('a program throws as it is defined when its fallback names none of its operand groups', () => {
	const root = programs(config).over<RunContext>();
	for (const group of ['other', 'nope'])
		expect(() =>
			root.program({
				name: 'fx',
				commands: [
					root.group({
						name: 'other',
						description: 'Something else.',
						commands: [
							root.leaf({
								name: 'go',
								description: 'Go.',
								plan: () => ({ steps: [] }),
							}),
						],
					}),
				],
				session: () => ({
					context: base => ({ ...base, greeting: '' }),
				}),
				fallback: { ...FALLBACK, group },
			}),
		).toThrow(
			`fx's fallback, ${group}, names none of its operand groups`,
		);
});
