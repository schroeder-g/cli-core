import { describe, expect, mock, test } from 'bun:test';
import { tmpdir } from 'node:os';

import {
	fixtureTree,
	hermetic,
	runCaptured,
	screen,
	stdin,
	terminal,
} from '../../testing/index.ts';
import { object, option, string } from '../../args/index.ts';
import { builders } from '../builders.ts';
import type { Action, Context } from '../command.ts';
import { Failure } from '../errors.ts';
import type { Plan, Secret } from '../plan.ts';
import { commands } from '../program.ts';
import type { Session } from '../program.ts';
import { config, fixture, LAZY, run } from './fixture.ts';

const SECRET_VALUE = 'hunter2';

const { leaf } = builders<Context>();

const resolveSecret = mock(() => Promise.resolve(SECRET_VALUE));

const secret: Secret = {
	ref: 'op://vault/item/field',
	resolve: resolveSecret,
};

const plan = (root: string): Plan => ({
	steps: [
		{
			title: 'first',
			cwd: root,
			argv: ['echo', 'one', secret],
			env: { TOKEN: secret, PLAIN: 'visible' },
		},
		{
			title: 'second',
			cwd: 'src',
			argv: ['echo', 'two words', 'line\nbreak\u001b[0m'],
			unless: {
				describe: 'already done',
				check: () => Promise.resolve(true),
			},
		},
	],
	finally: [{ title: 'last', cwd: `${root}/apps`, argv: ['rm', 'x'] }],
});

const action = (log: string[], readOnly?: boolean): Action => ({
	describe: () => ['would act'],
	run: ctx => {
		log.push('ran');
		ctx.stdout.write('acted\n');
		return Promise.resolve(0);
	},
	readOnly,
});

const fixtures = (ran: string[]) =>
	fixtureTree(
		leaf({
			name: 'fx',
			description: 'Fixture.',
			plan: (_value, ctx) => Promise.resolve(plan(ctx.root)),
		}),
		leaf({
			name: 'act',
			description: 'Acts.',
			plan: () => Promise.resolve(action(ran)),
		}),
		leaf({
			name: 'peek',
			description: 'Reads.',
			plan: () => Promise.resolve(action(ran, true)),
		}),
		leaf({
			name: 'preview',
			description: 'Answers its own dry run.',
			plan: () => ({
				dryRun: 'self',
				describe: () => {
					throw new Error('a self-answering action is never described');
				},
				run: ctx => {
					ctx.stdout.write(ctx.dryRun ? 'would write\n' : 'wrote\n');
					return 0;
				},
			}),
		}),
		leaf({
			name: 'fail',
			description: 'Fails.',
			plan: () => Promise.reject(new Failure('busy port')),
		}),
		leaf({
			name: 'boom',
			description: 'Throws.',
			plan: () => Promise.reject(new TypeError('boom')),
		}),
		leaf({
			name: 'ask',
			description: 'Asks twice.',
			plan: async (_value, ctx) => {
				const first = await ctx.prompt('first? ');
				const second = await ctx.prompt('second? ');
				ctx.stdout.write(`${first}+${second}\n`);
				return { steps: [] };
			},
		}),
	);

const groupLine = (group: string) =>
	new RegExp(`^\\s*${group}\\s`, 'm');

/** A session over the fixture's that counts the contexts it builds. */
const counting = () => {
	let built = 0;
	return {
		built: () => built,
		session: (): Session<Context> => ({
			context: base => {
				built++;
				return { ...base, root: tmpdir() };
			},
		}),
	};
};

describe('the program run', () => {
	test('-h is --help, at the root and under a group', async () => {
		const short = await run(['-h']);
		expect(short.code).toBe(0);
		expect(short.stdout).toBe((await run(['--help'])).stdout);
		expect(short.stdout).toContain('-h, --help');
		for (const group of ['infra', 'dev', 'doctor', 'i', 'completion'])
			expect(short.stdout).toMatch(groupLine(group));
		const dev = await run(['dev', '-h']);
		expect(dev.code).toBe(0);
		expect(dev.stdout).toBe((await run(['dev', '--help'])).stdout);
	});

	test('help at the root and at a group: a synopsis, Commands, then Flags', async () => {
		const synopsis = (path: string[]) =>
			`Usage: fx ${path.map(word => `${word} `).join('')}[--dry-run] [--config FILE] [(-q/--quiet | [-v/--verbose...])] COMMAND [ARG...]\n`;

		const cases: readonly [string[], string][] = [
			[[], '--env'],
			[['dev'], '--fresh'],
			[['infra'], '--env'],
		];
		for (const [path, leafFlag] of cases) {
			const { stdout } = await run([...path, '--help']);
			expect(stdout).toContain(synopsis(path));
			const commands = stdout.indexOf('\nCommands:\n');
			const flags = stdout.indexOf('\nFlags:\n');
			expect(commands).toBeGreaterThan(0);
			expect(flags).toBeGreaterThan(commands);
			expect(stdout.split('Flags:')).toHaveLength(2);
			expect(stdout).toMatch(groupLine('--dry-run'));
			expect(stdout).not.toContain(leafFlag);
		}
	});

	test('the brief opens the root help, the description follows its usage, the footer and the exit codes close every page', async () => {
		const root = await run(['--help']);
		const [brief, usage, blank, description] = root.stdout.split('\n');
		expect(brief).toBe('Fixes things.');
		expect(usage).toMatch(/^Usage: fx /);
		expect(blank).toBe('');
		expect(description).toBe(
			'A fixture over every kind of command the core offers.',
		);
		expect(root.stdout).toMatch(
			/\n\nEach command explains itself under fx help COMMAND\.\n\nExit codes: [^\n]+\.\n$/,
		);
		const dev = await run(['dev', '--help']);
		expect(dev.stdout).toMatch(/^Usage: fx dev /);
		expect(dev.stdout).not.toContain('Fixes things.');
		expect(dev.stdout).not.toContain('every kind of command');
		expect(dev.stdout).toMatch(
			/\n\nEach command explains itself under fx help COMMAND\.\n\nExit codes: [^\n]+\.\n$/,
		);
	});

	test('colours help on a terminal, unless the env names NO_COLOR', async () => {
		const ESC = '\u001b[';

		const help = async (env?: Record<string, string>) => {
			const stdout = screen();
			const { code } = await run(['--help'], { stdout, env });
			expect(code).toBe(0);
			return stdout.text();
		};

		expect(await help()).toContain(ESC);
		const plain = await help({ NO_COLOR: '1' });
		expect(plain).toContain('Usage: fx');
		expect(plain).not.toContain(ESC);
	});

	test("a leaf's help lists its flags under Flags, the globals after them", async () => {
		const { stdout } = await run(['dev', 'start', '--help']);
		expect(stdout).toMatch(
			/^Usage: fx dev start \[-s\/--service SERVICES\] --fresh \[--dry-run\]/,
		);
		expect(stdout).not.toContain('Commands:');
		const flags = stdout.split('\nFlags:\n')[1];
		expect(flags).toMatch(groupLine('--fresh'));
		expect(flags?.indexOf('--fresh')).toBeLessThan(
			flags?.indexOf('--dry-run') ?? -1,
		);
	});

	test('refuses an unknown command under the root usage', async () => {
		const { code, stderr, stdout } = await run(['nope']);
		expect(code).toBe(2);
		expect(stderr).toMatch(
			/^Usage: fx \[--dry-run\] .* COMMAND \[ARG\.\.\.\]\n/,
		);
		expect(stderr).not.toContain('doctor');
		expect(stderr).toMatch(/\nError: .*nope.*\n$/);
		expect(stdout).toBe('');
	});

	test("a mistake inside a command gets that command's usage", async () => {
		const usageOf = (text: string) => text.split('\n\n')[0];

		const cases: readonly [string[], string[], RegExp][] = [
			[['dev', 'start', '--nope'], ['dev', 'start'], /nope/],
			[['dev', 'nope'], ['dev'], /nope/],
			[['infra', 'up'], ['infra', 'up'], /Missing option/],
		];
		for (const [argv, opened, error] of cases) {
			const { code, stderr, stdout } = await run(argv);
			const help = await run(['help', ...opened]);
			const errorLine = stderr.split('\n').at(-2);
			expect(code).toBe(2);
			expect(stdout).toBe('');
			expect(errorLine).toMatch(error);
			expect(stderr).toBe(`${usageOf(help.stdout)}\n${errorLine}\n`);
		}
	});

	test('help for a command that does not exist prints the usage of the command it reached, then the error', async () => {
		const usageOf = (text: string) => text.split('\n\n')[0];

		const { code, stderr, stdout } = await run(['help', 'dev', 'frob']);
		const help = await run(['help', 'dev']);
		expect(code).toBe(2);
		expect(stdout).toBe('');
		expect(stderr).toBe(
			`${usageOf(help.stdout)}\nError: Unexpected option or subcommand: \`frob\`.\n`,
		);
	});

	test('a bare group prints its own help, and globals alone the root usage', async () => {
		for (const argv of [['dev'], ['-q', 'dev']]) {
			const { code, stdout, stderr } = await run(argv);
			expect(code).toBe(2);
			expect(stdout).toBe('');
			expect(stderr).toBe((await run(['help', 'dev'])).stdout);
			expect(stderr).toMatch(groupLine('start'));
		}
		for (const argv of [[], ['-q']]) {
			const { code, stderr } = await run(argv);
			expect(code).toBe(2);
			expect(stderr).toContain('Usage');
			expect(stderr).not.toContain('Error');
		}
	});

	test('completes from the parser, the builder over the groups alone', async () => {
		const { code, stdout } = await run(['completion', 'zsh']);
		expect(code).toBe(0);
		expect(stdout).toContain('compdef');
		const leaves = await run(['completion', 'zsh', 'dev', '']);
		expect(leaves.stdout).toMatch(/^start\b/m);
		const groups = await run(['completion', 'zsh', 'i', '']);
		expect(groups.stdout).toMatch(/^dev\b/m);
		expect(groups.stdout).toMatch(/^infra\b/m);
		expect(groups.stdout).not.toMatch(/^doctor\b/m);
	});

	test("completes a leaf's flags, long ones included, on nothing or a dash", async () => {
		for (const word of ['', '-']) {
			const { stdout } = await run([
				'completion',
				'zsh',
				'dev',
				'start',
				word,
			]);
			expect(stdout).toMatch(/^--fresh\b/m);
			expect(stdout).toMatch(/^--dry-run\b/m);
		}
		const dashed = await run([
			'completion',
			'zsh',
			'dev',
			'start',
			'-',
		]);
		expect(dashed.stdout).toMatch(/^-q\b/m);
	});

	test('completes no flag where an option waits for its value', async () => {
		for (const word of ['', '-']) {
			const { stdout } = await run([
				'completion',
				'zsh',
				'doctor',
				'--env',
				word,
			]);
			expect(stdout).not.toMatch(/^--dry-run\b/m);
		}
	});

	test('completes a group with its commands alone', async () => {
		const { stdout } = await run(['completion', 'zsh', 'dev', '']);
		expect(stdout).toMatch(/^start\b/m);
		expect(stdout).not.toMatch(/^--dry-run\b/m);
	});

	test('loads a lazy group only for an argv that opens on it', async () => {
		const loads = (text: string) =>
			text.split('loading infra').length - 1;

		expect(loads((await run(['-vv', 'dev', '--help'])).stderr)).toBe(0);
		const help = await run(['-vv', 'infra', '--help']);
		expect(loads(help.stderr)).toBe(1);
		expect(help.stdout).toMatch(groupLine('up'));
		expect(help.stdout).not.toContain('--env');
		expect(
			loads((await run(['-vv', '--dry-run', 'infra', 'down'])).stderr),
		).toBe(1);
		expect(
			loads(
				(await run(['completion', 'zsh', '-vv', 'infra', 'up', '']))
					.stderr,
			),
		).toBe(1);
	});

	test("a lazy group loads for the run's command words, which it may read to load less", async () => {
		const asked: (readonly string[])[] = [];
		const { leaf: own, group, program } = commands(config).over();

		const nothing = () => ({ steps: [] });

		const recorded = program({
			name: 'rc',
			commands: [
				{
					manifest: LAZY,
					load: words => {
						asked.push(words);
						return group({
							name: LAZY.name,
							description: LAZY.description,
							commands: [
								own({
									name: 'up',
									description: LAZY.leaves.up,
									plan: nothing,
								}),
								own({
									name: 'down',
									description: LAZY.leaves.down,
									plan: nothing,
								}),
							],
						});
					},
				},
				own({ name: 'other', description: 'Other.', plan: nothing }),
			],
			session: () => ({ context: base => base }),
		});
		for (const argv of [
			['-q', 'infra', 'up'],
			['help', 'infra'],
			['completion', 'zsh', 'infra', 'u'],
			['--dry-run', '--config', 'fx.toml', 'infra', 'down'],
		])
			await runCaptured(recorded.run, argv, { load: hermetic(config) });
		expect(asked).toEqual([
			['infra', 'up'],
			['help', 'infra'],
			['completion', 'zsh', 'infra', 'u'],
			['infra', 'down'],
		]);
	});

	test("reads a help flag as the value of a lazy group's option once the group loads, and loads the config", async () => {
		const { leaf: own, group, program } = commands(config).over();
		const titled = program({
			name: 'tt',
			commands: [
				{
					manifest: {
						name: 'notes',
						description: 'Notes.',
						leaves: { add: 'Add a note.' },
					},
					load: () =>
						group({
							name: 'notes',
							description: 'Notes.',
							commands: [
								own({
									name: 'add',
									description: 'Add a note.',
									args: object({
										title: option(
											'--title',
											string({ metavar: 'TITLE' }),
										),
									}),
									plan: ({ title }) => ({
										readOnly: true,
										run: ctx => {
											ctx.out(`added ${title}`);
											return 0;
										},
									}),
								}),
							],
						}),
				},
			],
			session: () => ({ context: base => base }),
		});
		const loads: (string | undefined)[] = [];
		const ran = await runCaptured(
			titled.run,
			['notes', 'add', '--title', '-h'],
			{
				load: path => {
					loads.push(path);
					return hermetic(config)(path);
				},
			},
		);
		expect(ran).toEqual({ code: 0, stdout: 'added -h\n', stderr: '' });
		expect(loads).toStrictEqual([undefined]);
	});

	test('builds the context only for a leaf about to plan', async () => {
		const count = counting();
		for (const argv of [['--help'], ['completion', 'zsh'], ['dev']])
			await run(argv, { session: count.session });
		expect(count.built()).toBe(0);
		expect(
			(
				await run(['--dry-run', 'dev', 'stop'], {
					session: count.session,
				})
			).code,
		).toBe(0);
		expect(count.built()).toBe(1);
	});

	test('opens a screen for its group alone on a terminal', async () => {
		const onTerminal = async (argv: readonly string[]) => {
			const stdout = screen();
			const ran = await run(argv, {
				stdin: terminal(),
				stdout,
				stderr: screen(),
			});
			return { code: ran.code, stdout: stdout.text() };
		};

		expect(await onTerminal(['dev'])).toEqual({
			code: 0,
			stdout: 'the dev screen\n',
		});
		expect(await onTerminal(['--dry-run', 'dev'])).toEqual({
			code: 2,
			stdout: '',
		});
	});

	test('opens no builder for a bare --dry-run, as it opens no screen for a group', async () => {
		const input = terminal();
		const stderr = screen();
		const ending = setTimeout(() => input.end(), 200);
		const { code } = await run(['--dry-run'], {
			stdin: input,
			stdout: screen(),
			stderr,
			env: { NO_COLOR: '1' },
		});
		clearTimeout(ending);
		expect(code).toBe(2);
		expect(stderr.text()).toStartWith('Fixes things.\nUsage: fx ');
		expect(fixture.needs([], 'infra', true)).toBe(true);
		expect(fixture.needs(['--dry-run'], 'infra', true)).toBe(false);
	});

	test('opens no screen and no builder unless stdin, stdout and stderr are all terminals', async () => {
		for (const argv of [['dev'], []]) {
			const input = terminal();
			const ending = setTimeout(() => input.end(), 200);
			const { code, stdout, stderr } = await run(argv, {
				stdin: input,
			});
			clearTimeout(ending);
			expect(code).toBe(2);
			expect(stdout).toBe('');
			expect(stderr).toContain('Usage:');
		}
	});

	test('refuses a builder path naming no group, or no terminal', async () => {
		const named = await run(['i', 'nope']);
		expect(named.code).toBe(2);
		expect(named.stderr).toContain('nope');
		const offTerminal = await run(['i']);
		expect(offTerminal.code).toBe(2);
		expect(offTerminal.stderr).toContain('needs a terminal');
	});

	test('prints the plan under dry-run', async () => {
		const program = fixtures([]);
		resolveSecret.mockClear();
		const { code, stdout, stderr } = await run(
			['-vv', '--dry-run', 'fx'],
			{ program },
		);
		expect(code).toBe(0);
		expect(
			stdout.split('\n').filter(line => line.startsWith('$ ')),
		).toEqual([
			'$ echo one <op://vault/item/field>',
			"$ echo 'two words' $'line\\nbreak\\e[0m'",
			'$ rm x',
		]);
		expect(stdout).toContain(
			'  env: TOKEN ← op://vault/item/field, PLAIN',
		);
		expect(stdout.match(/^  cwd: (.*)$/gm)).toEqual([
			'  cwd: .',
			'  cwd: src',
			'  cwd: apps',
		]);
		expect(stdout).toContain('  only if not: already done');
		expect(stdout).toMatch(/\nfinally:\n# last\n/);
		expect(resolveSecret).not.toHaveBeenCalled();
		for (const text of [stdout, stderr]) {
			expect(text).not.toContain(SECRET_VALUE);
			expect(text).not.toContain('visible');
		}
	});

	test('describes an action under dry-run', async () => {
		const ran: string[] = [];
		const program = fixtures(ran);
		const described = await run(['--dry-run', 'act'], { program });
		expect(described.code).toBe(0);
		expect(described.stdout).toBe('would act\n');
		expect(ran).toEqual([]);
		const peeked = await run(['--dry-run', 'peek'], { program });
		expect(peeked.code).toBe(0);
		expect(peeked.stdout).toBe('acted\n');
		expect(ran).toEqual(['ran']);
		const acted = await run(['act'], { program });
		expect(acted.code).toBe(0);
		expect(acted.stdout).toBe('acted\n');
		expect(ran).toEqual(['ran', 'ran']);
	});

	test('runs an action that answers its own dry run, which reads it from its context', async () => {
		const program = fixtures([]);
		expect(await run(['--dry-run', 'preview'], { program })).toEqual({
			code: 0,
			stdout: 'would write\n',
			stderr: '',
		});
		expect(await run(['preview'], { program })).toEqual({
			code: 0,
			stdout: 'wrote\n',
			stderr: '',
		});
	});

	test('maps a failure to 1 and an unknown error to 1 with its stack at debug', async () => {
		const program = fixtures([]);
		const failed = await run(['fail'], { program });
		expect(failed.code).toBe(1);
		expect(failed.stderr).toBe('error: busy port\n');
		const thrown = await run(['boom'], { program });
		expect(thrown.code).toBe(1);
		expect(thrown.stderr).toBe('error: boom\n');
		const traced = await run(['-v', 'boom'], { program });
		expect(traced.code).toBe(1);
		expect(traced.stderr).toMatch(
			/error: boom\ndebug: TypeError: boom\n\s+at /,
		);
	});

	test('prompts through stdin and refuses when it ends', async () => {
		const program = fixtures([]);
		const answered = await run(['--dry-run', 'ask'], {
			program,
			stdin: stdin({ tty: false, lines: ['staging', 'second'] }),
		});
		expect(answered.code).toBe(0);
		expect(answered.stdout).toBe('staging+second\n');
		expect(answered.stderr).toBe('first? second? ');
		const ended = await run(['--dry-run', 'ask'], {
			program,
			stdin: stdin({ tty: false, lines: ['only'] }),
		});
		expect(ended.code).toBe(2);
		expect(ended.stderr).toBe(
			'first? second? error: no answer to "second? ": input ended\n',
		);
	});
});
