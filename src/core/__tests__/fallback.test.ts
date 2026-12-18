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
import type { Fallback, Looked, OperandSite } from '../fallback.ts';
import { programs } from './programs.ts';
import type { RunProgramOptions } from '../program.ts';
import type { Surroundings } from '../surroundings.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

interface RunContext extends Context {
	readonly greeting: string;
}

interface SpecContext extends RunContext {
	readonly spec: Operand<string>;
}

/** What each word looks up to; any other is none. */
const LOOKED: Readonly<Record<string, Looked<string>>> = {
	alpha: { words: ['alpha'] },
	'alpha@T02': { words: ['alpha', 'task', 'T02'] },
	criteria: { words: ['criteria'] },
	claimed: { words: ['claim'] },
	dashed: { words: ['-dashed'] },
	closed: { unread: 'the server is closed' },
};

/** Each lookup asked: its word, its site and the run's greeting. */
const lookups: unknown[] = [];

/** Each completion asked: its word, and whether it had a deadline. */
const completions: unknown[] = [];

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
	complete: (word: string, around: Surroundings) => {
		completions.push({
			word,
			deadline: Number.isFinite(around.deadline),
		});
		return word === 'alpha' ? ['alpha'] : undefined;
	},
};

const dir = mkdtempSync(join(tmpdir(), 'fallback-'));
const configFile = join(dir, 'config.toml');
writeFileSync(configFile, 'greeting = "from the file"\n');

afterAll(() => rmSync(dir, { recursive: true, force: true }));

beforeEach(() => {
	lookups.length = 0;
	completions.length = 0;
});

/**
 * `fx spec [SPEC] (show [ID] | status | task [TASK] (claim --owner |
 * log) | notes|criteria add)`, `show` its alone verb and a screen at
 * it, beside `init` and `other`; `spec` a route when `routed`, and the
 * fallback over it unless `bare`.
 */
function fallbackProgram(routed: boolean, bare = false) {
	const root = programs(config).over<RunContext>();
	const specs = programs(config).over<SpecContext>();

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
	});
}

type Options = RunProgramOptions<RunContext, FixtureConfig>;

describe.each([false, true])(
	'a root fallback, its group routed: %p',
	routed => {
		const fx = fallbackProgram(routed);
		const plain = fallbackProgram(routed, true);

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
		): OperandSite => ({ next, purpose, onTerminal: false });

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
					site: { next: undefined, purpose: 'run', onTerminal: true },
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
				}),
			);
			expect(await run(['closed', '--help'])).toEqual(
				await noted(['closed', '--help'], {
					kind: 'unread',
					word: 'closed',
					unread: 'the server is closed',
					longForm: ['spec', 'closed', '--help'],
					purpose: 'help',
				}),
			);
			expect(await run(['i', 'closed'])).toEqual(
				await noted(['i', 'closed'], {
					kind: 'unread',
					word: 'closed',
					unread: 'the server is closed',
					longForm: ['i', 'spec', 'closed'],
					purpose: 'builder',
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
				})} marked\n`,
			});
			expect(lookups).toEqual([]);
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
