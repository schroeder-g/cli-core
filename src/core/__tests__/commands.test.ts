import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
	argument,
	nameListAsync,
	object,
	option,
	string,
} from '../../args/index.ts';
import { defineConfig, verbatim, z } from '../config.ts';
import { commandAt, commands } from '../../index.ts';
import type { Context } from '../../index.ts';
import {
	drive,
	hermetic,
	open as opened,
	runCaptured,
	screen,
	shown,
	terminal,
} from '../../testing/index.ts';
import { EXIT_CODES, FAILED, INTERRUPTED, REFUSED } from '../exit.ts';
import type { ExitMeaning } from '../exit.ts';
import type { Secret } from '../plan.ts';

const ESCAPE = '\u001b';

/** Whether `A` and `B` are one type, as the compiler judges it. */
type Equal<A, B> =
	(<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2
		? true
		: false;

interface GreetContext extends Context {
	readonly greeting: string;
}

const config = defineConfig({
	name: 'greet',
	envPrefix: 'GREET_',
	schema: z
		.strictObject({ greeting: z.string().default('hello') })
		.prefault({}),
	variables: { GREETING: { path: ['greeting'], read: verbatim } },
});

const { leaf, group, program } = commands(config).over<GreetContext>();

const greet = leaf({
	name: 'greet',
	description: 'Greet someone.',
	args: object({ who: argument(string({ metavar: 'WHO' })) }),
	plan: ({ who }, ctx) => ({
		steps: [
			{ title: 'Greet', cwd: '.', argv: ['echo', ctx.greeting, who] },
		],
	}),
});

const wave = leaf({
	name: 'wave',
	description: 'Wave.',
	plan: () => ({
		describe: () => ['wave'],
		run: ctx => {
			ctx.stdout.write('o/\n');
			return 0;
		},
	}),
});

const token: Secret = { ref: 'the token', resolve: () => 'sesame' };

const open = leaf({
	name: 'open',
	description: 'Open up.',
	plan: () => ({
		steps: [
			{
				title: 'Skipped',
				cwd: '.',
				argv: ['echo', 'skipped'],
				unless: { describe: 'always', check: () => true },
			},
			{ title: 'Say it', cwd: '.', argv: ['echo', token] },
		],
	}),
});

const loud = group({
	name: 'loud',
	description: 'Say things loudly.',
	commands: [
		leaf({
			name: 'shout',
			description: 'Shout.',
			plan: () => ({ steps: [] }),
		}),
		leaf({
			name: 'roar',
			description: 'Roar.',
			plan: () => ({ steps: [] }),
		}),
	],
	screen: ctx => {
		ctx.stdout.write(
			`${ctx.greeting.toUpperCase()} from the loud screen\n`,
		);
		return 0;
	},
});

const later = group({
	name: 'later',
	description: 'Loaded when asked.',
	screen: ctx => {
		ctx.stdout.write('the later screen\n');
		return 0;
	},
	commands: [
		leaf({
			name: 'up',
			description: 'Up.',
			plan: () => ({ steps: [] }),
		}),
		leaf({
			name: 'down',
			description: 'Down.',
			plan: () => ({ steps: [] }),
		}),
	],
});

const greeter = program({
	name: 'gr',
	commands: [
		group({
			name: 'say',
			description: 'Say things.',
			commands: [greet, wave, open, loud],
			screen: ctx => {
				ctx.stdout.write(`${ctx.greeting} from the screen\n`);
				return 0;
			},
		}),
		{
			name: 'later',
			description: 'Loaded when asked.',
			group: {
				whole: () => later,
				members: [
					{ name: 'up', description: 'Up.' },
					{ name: 'down', description: 'Down.' },
				],
			},
		},
	],
	session: run => ({
		context: base => ({
			...base,
			root: tmpdir(),
			greeting: run.config().greeting,
		}),
	}),
});

type SessionConfig = ReturnType<
	Parameters<Parameters<typeof program>[0]['session']>[0]['config']
>;

const run = (argv: readonly string[], env = {}) =>
	runCaptured(greeter.run, argv, { load: hermetic(config, env) });

const onTerminal = async (argv: readonly string[]) => {
	const stdout = screen();
	const code = await greeter.run(argv, {
		load: hermetic(config),
		stdin: terminal(),
		stdout,
		stderr: screen(),
	});
	return { code, stdout: stdout.text() };
};

describe('a program of leaves alone', () => {
	const flat = program({
		name: 'fl',
		commands: [greet, wave],
		session: run => ({
			context: base => ({
				...base,
				root: tmpdir(),
				greeting: run.config().greeting,
			}),
		}),
	});

	const runFlat = (argv: readonly string[]) =>
		runCaptured(flat.run, argv, { load: hermetic(config) });

	test('builds and runs its leaves', async () => {
		const planned = await runFlat(['--dry-run', 'greet', 'ada']);
		expect(planned.code).toBe(0);
		expect(planned.stdout).toContain('$ echo hello ada');
	});

	test('has no builder leaf, since there is no group to build at', async () => {
		const help = await runFlat(['--help']);
		expect(help.code).toBe(0);
		expect(help.stdout).toMatch(/\n  greet\s/);
		expect(help.stdout).not.toMatch(/\n  i\s/);
		const builder = await runFlat(['i']);
		expect(builder.code).toBe(2);
		expect(builder.stderr).toMatch(/Error: .*\bi\b/);
	});
});

describe('a program built from its commands', () => {
	test("its config's type is the one the config's schema gives", () => {
		const inferred: Equal<SessionConfig, { greeting: string }> = true;
		expect(inferred).toBe(true);
	});

	test('a leaf takes its name, description, args and planner as one object', async () => {
		const help = await run(['help', 'say']);
		expect(help.stdout).toMatch(/greet\s+Greet someone\./);
		const planned = await run(['--dry-run', 'say', 'greet', 'ada'], {
			GREET_GREETING: 'hi',
		});
		expect(planned.code).toBe(0);
		expect(planned.stdout).toContain('$ echo hi ada');
	});

	test('a leaf given no args takes nothing', async () => {
		expect(await run(['say', 'wave'])).toMatchObject({
			code: 0,
			stdout: 'o/\n',
		});
		expect((await run(['say', 'wave', 'extra'])).code).toBe(2);
		expect((await run(['say', 'wave', '--loud'])).code).toBe(2);
	});

	test('a planner answers a plan or an action as it is, unawaited', async () => {
		const ran = await run(['say', 'greet', 'ada']);
		expect(ran.code).toBe(0);
		expect(ran.stdout).toBe('hello ada\n');
		const described = await run(['--dry-run', 'say', 'wave']);
		expect(described).toMatchObject({ code: 0, stdout: 'wave\n' });
	});

	test("a step's check and a secret answer as they are, unawaited", async () => {
		expect(await run(['say', 'open'])).toMatchObject({
			code: 0,
			stdout: 'sesame\n',
		});
	});

	test('a lazy group loads as it is, unawaited', async () => {
		const planned = await run(['--dry-run', 'later', 'up']);
		expect(planned.code).toBe(0);
	});

	test("a group's screen opens for the group named alone on a terminal, answering its code as it is, unawaited", async () => {
		expect(await onTerminal(['say'])).toMatchObject({
			code: 0,
			stdout: 'hello from the screen\n',
		});
	});

	test("a nested group's screen opens for its path named alone", async () => {
		expect(await onTerminal(['say', 'loud'])).toMatchObject({
			code: 0,
			stdout: 'HELLO from the loud screen\n',
		});
	});

	test("a lazy group's screen opens once the group has loaded", async () => {
		expect(await onTerminal(['later'])).toMatchObject({
			code: 0,
			stdout: 'the later screen\n',
		});
	});

	test('no screen opens under a dry run or a help request', async () => {
		for (const argv of [
			['--dry-run', 'say'],
			['--dry-run', 'say', 'loud'],
			['--dry-run', 'later'],
		])
			expect(await onTerminal(argv)).toMatchObject({
				code: 2,
				stdout: '',
			});
		for (const argv of [
			['say', '--help'],
			['help', 'say', 'loud'],
			['later', '--help'],
		]) {
			const help = await onTerminal(argv);
			expect(help.code).toBe(0);
			expect(help.stdout).not.toContain('screen');
			expect(help.stdout).toContain('Usage:');
		}
	});

	test('a leaf under a group with a screen runs, and opens none', async () => {
		expect(await onTerminal(['say', 'wave'])).toMatchObject({
			code: 0,
			stdout: 'o/\n',
		});
	});
});

describe("a run's environment", () => {
	const shown = program({
		name: 'en',
		commands: [
			leaf({
				name: 'show',
				description: 'Show the run.',
				plan: () => ({
					describe: () => [],
					run: ctx => {
						ctx.stdout.write(
							`${ctx.greeting} ${ctx.env.GREET_WHO} ${ctx.cwd}\n`,
						);
						return 0;
					},
				}),
			}),
			wave,
		],
		session: run => ({
			context: base => ({ ...base, greeting: run.config().greeting }),
		}),
	});

	test("reads the config's variables from the env it was given, and hands it and the cwd to the context", async () => {
		const ran = await runCaptured(shown.run, ['show'], {
			env: {
				HOME: join(tmpdir(), 'cli-env-no-home'),
				GREET_GREETING: 'hi',
				GREET_WHO: 'ada',
			},
			cwd: '/somewhere',
		});
		expect(ran).toMatchObject({
			code: 0,
			stdout: 'hi ada /somewhere\n',
		});
	});
});

describe('the globals a program declares', () => {
	const asked = leaf({
		name: 'asked',
		description: 'Print what was asked.',
		plan: () => ({
			describe: () => [],
			run: ctx => {
				ctx.stdout.write(`json=${ctx.json} yes=${ctx.yes}\n`);
				return 0;
			},
		}),
	});

	const session = () => ({
		context: (base: Context) => ({ ...base, greeting: 'hello' }),
	});

	const declaring = program({
		name: 'dc',
		globals: { json: true, yes: true },
		commands: [asked, wave],
		session,
	});

	const plain = program({
		name: 'pl',
		commands: [asked, wave],
		session,
	});

	const placed = program({
		name: 'gp',
		globals: { json: true, yes: true },
		commands: [
			group({
				name: 'dev',
				description: 'Run it here.',
				commands: [asked, wave],
				screen: ctx => {
					ctx.stdout.write('the dev screen\n');
					return 0;
				},
			}),
			greet,
		],
		session,
	});

	const runOf = (defined: typeof plain) => (argv: readonly string[]) =>
		runCaptured(defined.run, argv, { load: hermetic(config) });

	test('reach the action through its context, at any position', async () => {
		for (const argv of [
			['--json', 'asked'],
			['asked', '--json'],
		])
			expect(await runOf(declaring)(argv)).toMatchObject({
				code: 0,
				stdout: 'json=true yes=false\n',
			});
		expect(
			await runOf(declaring)(['--yes', 'asked', '--json']),
		).toMatchObject({ code: 0, stdout: 'json=true yes=true\n' });
	});

	test('are listed under Flags and offered by completion', async () => {
		const { stdout } = await runOf(declaring)(['--help']);
		const flags = stdout.split('\nFlags:\n')[1] ?? '';
		expect(flags).toMatch(
			/\n?\s+--json\s+Print the result alone, as JSON\./,
		);
		expect(flags).toMatch(
			/\s+--yes\s+Answer yes to every confirmation\./,
		);
		const offered = await runOf(declaring)([
			'completion',
			'zsh',
			'asked',
			'-',
		]);
		expect(offered.stdout).toMatch(/^--json\b/m);
		expect(offered.stdout).toMatch(/^--yes\b/m);
	});

	test('open a screen and list the root as the other globals do', async () => {
		for (const argv of [
			['--yes', 'dev'],
			['dev', '--json'],
		]) {
			const stdout = screen();
			const code = await placed.run(argv, {
				load: hermetic(config),
				stdin: terminal(),
				stdout,
				stderr: screen(),
			});
			expect({ code, stdout: stdout.text() }).toEqual({
				code: 0,
				stdout: 'the dev screen\n',
			});
		}
		const { result } = await drive(
			opened((stdin, stderr) =>
				placed.run(['--json'], {
					load: hermetic(config),
					stdin,
					stdout: stderr,
					stderr,
				}),
			),
			[shown('❯ dev', ESCAPE)],
		);
		expect(result).toBe(0);
		for (const argv of [['--json'], ['--yes', '-q']]) {
			const listed = await runCaptured(placed.run, argv, {
				load: hermetic(config),
			});
			expect(listed.code).toBe(2);
			expect(listed.stderr).toStartWith('Usage: gp ');
			expect(listed.stderr).not.toContain('Error');
		}
	});

	test('are false, and refused as flags, where the program declares none', async () => {
		expect(await runOf(plain)(['asked'])).toMatchObject({
			code: 0,
			stdout: 'json=false yes=false\n',
		});
		expect((await runOf(plain)(['asked', '--json'])).code).toBe(2);
		expect((await runOf(plain)(['--help'])).stdout).not.toMatch(
			/^\s+(?:-\w, )?--json\b/m,
		);
	});
});

describe("a command's own footer", () => {
	const closed = program({
		name: 'ft',
		footer: 'The program closes every page.',
		commands: [
			group({
				name: 'say',
				description: 'Say things.',
				footer: 'The group closes its own page.',
				commands: [
					leaf({
						name: 'hush',
						description: 'Hush.',
						footer: 'The leaf closes its own page.',
						plan: () => ({ steps: [] }),
					}),
					wave,
				],
			}),
			greet,
		],
		session: () => ({
			context: base => ({ ...base, greeting: 'hello' }),
		}),
	});

	const help = async (argv: readonly string[]) =>
		(await runCaptured(closed.run, argv, { load: hermetic(config) }))
			.stdout;

	test("closes that command's help page, above the program's footer and the exit codes", async () => {
		expect(await help(['say', 'hush', '--help'])).toMatch(
			/\n\nThe leaf closes its own page\.\n\nThe program closes every page\.\n\nExit codes: [^\n]+\.\n$/,
		);
		expect(await help(['help', 'say'])).toMatch(
			/\n\nThe group closes its own page\.\n\nThe program closes every page\.\n\nFind a command: ft help <word>\n\nExit codes: [^\n]+\.\n$/,
		);
	});

	test("is no other command's", async () => {
		for (const argv of [
			['--help'],
			['say', 'wave', '--help'],
			['greet', '--help'],
		]) {
			const page = await help(argv);
			expect(page).toContain('The program closes every page.');
			expect(page).not.toContain('closes its own page');
		}
	});

	test('laid out in lines keeps each line, its indent and a blank line between', async () => {
		const LINES = ['First, kept.', '  indented', '', 'after a blank'];
		const lined = program({
			name: 'ln',
			commands: [
				group({
					name: 'say',
					description: 'Say things.',
					footer: LINES,
					commands: [
						leaf({
							name: 'hush',
							description: 'Hush.',
							footer: LINES,
							plan: () => ({ steps: [] }),
						}),
						wave,
					],
				}),
				greet,
			],
			session: () => ({
				context: base => ({ ...base, greeting: 'hello' }),
			}),
		});
		for (const [argv, after] of [
			[['say', 'hush', '--help'], ''],
			[['help', 'say'], 'Find a command: ln help <word>\n\n'],
		] as const)
			expect(
				(await runCaptured(lined.run, argv, { load: hermetic(config) }))
					.stdout,
			).toContain(`\n\n${LINES.join('\n')}\n\n${after}Exit codes: `);
	});
});

describe("a program's exit codes", () => {
	const CORE =
		'\n\nExit codes: 0 done; 1 failed; 2 refused or a usage error; 130 interrupted.\n';

	const exiting = (exits?: readonly ExitMeaning[]) =>
		program({
			name: 'ex',
			exits,
			commands: [wave, greet],
			session: () => ({
				context: base => ({ ...base, greeting: 'hello' }),
			}),
		});

	const help = async (
		defined: ReturnType<typeof exiting>,
		argv: readonly string[],
	) =>
		(await runCaptured(defined.run, argv, { load: hermetic(config) }))
			.stdout;

	test("close every help page, cli-core's own by default", async () => {
		for (const argv of [
			['--help'],
			['wave', '--help'],
			['help', 'greet'],
		])
			expect(await help(exiting(), argv)).toEndWith(CORE);
		expect(EXIT_CODES.map(({ code }) => code)).toEqual([
			0,
			FAILED,
			REFUSED,
			INTERRUPTED,
		]);
	});

	test('are the ones a program declares, in their place', async () => {
		const declared = exiting([
			{ code: 0, means: 'done' },
			{ code: 3, means: 'denied' },
		]);
		for (const argv of [['--help'], ['wave', '--help']]) {
			const page = await help(declared, argv);
			expect(page).toEndWith('\n\nExit codes: 0 done; 3 denied.\n');
			expect(page).not.toContain('interrupted');
		}
	});
});

describe("a group's aliases", () => {
	const said = group({
		name: 'say',
		description: 'Say things.',
		aliases: ['s', 'speak'],
		commands: [wave, greet],
		screen: ctx => {
			ctx.stdout.write('the say screen\n');
			return 0;
		},
	});

	const aliased = program({
		name: 'al',
		commands: [said, open],
		session: () => ({
			context: base => ({ ...base, root: tmpdir(), greeting: 'hello' }),
		}),
	});

	const runAliased = (argv: readonly string[]) =>
		runCaptured(aliased.run, argv, { load: hermetic(config) });

	test('each parses and runs as the group does', async () => {
		for (const alias of ['s', 'speak'])
			expect(await runAliased([alias, 'wave'])).toMatchObject({
				code: 0,
				stdout: 'o/\n',
			});
		expect(commandAt([said, open], ['speak', 'wave'])).toBe(wave);
	});

	test('each opens the group alone as the group does: its screen on a terminal, its help off one', async () => {
		const stdout = screen();
		const code = await aliased.run(['s'], {
			load: hermetic(config),
			stdin: terminal(),
			stdout,
			stderr: screen(),
		});
		expect({ code, stdout: stdout.text() }).toEqual({
			code: 0,
			stdout: 'the say screen\n',
		});
		const listed = await runAliased(['s']);
		expect(listed.code).toBe(2);
		expect(listed.stderr).toBe(
			(await runAliased(['help', 'say'])).stdout,
		);
	});

	test('none is offered by completion, at any prefix', async () => {
		for (const word of ['', 's', 'sp']) {
			const { stdout } = await runAliased(['completion', 'zsh', word]);
			expect(stdout).not.toMatch(/^(s|speak)\b(?!ay)/m);
		}
		const root = await runAliased(['completion', 'zsh', '']);
		expect(root.stdout).toMatch(/^say\b/m);
		const leaves = await runAliased(['completion', 'zsh', 's', '']);
		expect(leaves.stdout).toMatch(/^wave\b/m);
	});

	test('none is offered by completion where the group parses asynchronously', async () => {
		const named = group({
			name: 'named',
			description: 'Names.',
			aliases: ['n'],
			commands: [
				leaf({
					name: 'pick',
					description: 'Pick names.',
					args: object({
						names: option(
							'--names',
							nameListAsync(() => ['ada']),
						),
					}),
					plan: () => ({ steps: [] }),
				}),
				wave,
			],
		});
		expect(named.mode).toBe('async');
		const asynchronous = program({
			name: 'as',
			commands: [named, open],
			session: () => ({
				context: base => ({ ...base, greeting: 'hello' }),
			}),
		});

		const complete = (words: readonly string[]) =>
			runCaptured(asynchronous.run, ['completion', 'zsh', ...words], {
				load: hermetic(config),
			});

		const root = await complete(['']);
		expect(root.stdout).toMatch(/^named\b/m);
		expect(root.stdout).not.toMatch(/^n\b/m);
		expect((await complete(['n', ''])).stdout).toMatch(/^pick\b/m);
		expect(
			(await complete(['n', 'pick', '--names', ''])).stdout,
		).toMatch(/^ada\b/m);
	});

	test('none is listed by help as a command of its own', async () => {
		const { stdout } = await runAliased(['--help']);
		expect(stdout).toMatch(/\n  say\s+Say things\./);
		expect(stdout).not.toMatch(/\n  (s|speak)\s/);
	});
});
