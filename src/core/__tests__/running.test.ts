import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { object } from '@optique/core/constructs';
import { optional } from '@optique/core/modifiers';
import { argument, flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import {
	drive,
	globalSteps,
	hermetic,
	open,
	runCaptured,
	screen,
	shown,
	terminal,
} from '../../testing/index.ts';
import { cli } from '../cli.ts';
import type { Types } from '../cli.ts';
import type {
	Context,
	Operand,
	RunningProgram,
	Screen,
} from '../command.ts';
import type { ProgramRun } from '../run.ts';
import { programs } from './programs.ts';
import { config } from './fixture.ts';

const ENTER = '\r';

const ESCAPE = '\u001b';

interface Shown extends Context {
	readonly shown: string;
}

const { leaf, group, notBuilt, operandGroup, program } =
	programs(config).over<Shown>();

const nothing = () => ({ steps: [] });

/** A leaf that writes its name and the run's globals as it runs. */
const saying = (name: string) =>
	leaf({
		name,
		description: `Say ${name}.`,
		plan: () => ({
			describe: () => [],
			run: ctx => {
				ctx.stdout.write(`${name} yes=${ctx.yes} ${ctx.shown}\n`);
				return 3;
			},
		}),
	});

/**
 * A program whose root and `dev` group open `opened` with the handle
 * on the run, and whose `infra` group is a route, counting its loads.
 */
const programOver = (opened: Screen<Shown>) => {
	const loads: string[] = [];
	const defined = program({
		name: 'rn',
		globals: { yes: true },
		screen: opened,
		commands: [
			group({
				name: 'dev',
				description: 'Run it here.',
				screen: opened,
				commands: [
					saying('hello'),
					leaf({
						name: 'start',
						description: 'Start it.',
						args: object({ fresh: flag('--fresh') }),
						plan: nothing,
					}),
					leaf({
						name: 'stop',
						description: 'Stop it.',
						plan: notBuilt,
					}),
				],
			}),
			{
				name: 'infra',
				description: 'Loaded on demand.',
				group: {
					members: [
						{ name: 'up', description: 'Say up.' },
						{ name: 'down', description: 'Take it down.' },
					],
					whole: () => {
						loads.push('infra');
						return group({
							name: 'infra',
							description: 'Loaded on demand.',
							commands: [
								saying('up'),
								leaf({
									name: 'down',
									description: 'Take it down.',
									plan: notBuilt,
								}),
							],
						});
					},
				},
			},
		],
		session: () => ({
			context: base => ({
				...base,
				root: tmpdir(),
				shown: 'in session',
			}),
		}),
	});
	return { defined, loads };
};

/** One run on a terminal, its streams captured. */
const onTerminal = async (
	defined: ReturnType<typeof programOver>['defined'],
	argv: readonly string[],
) => {
	const stdout = screen();
	const stderr = screen();
	const code = await defined.run(argv, {
		load: hermetic(config),
		stdin: terminal(),
		stdout,
		stderr,
		env: { NO_COLOR: '1' },
	});
	return { code, stdout: stdout.text(), stderr: stderr.text() };
};

// The file fallback.test.ts writes too: a config `--config` names.
const dir = mkdtempSync(join(tmpdir(), 'running-'));
const configFile = join(dir, 'config.toml');
writeFileSync(configFile, 'greeting = "from the file"\n');

afterAll(() => rmSync(dir, { recursive: true, force: true }));

/**
 * `rn infra box [BOX] up`, `infra` a route listing `box` by name alone,
 * so before the load its stand-in reads `-- -s` as no operand's and
 * ends the options there; `box`'s screen runs `infra box b up`. Neither
 * `programOver` nor `specOver` has such a route. `seen` holds what the
 * screen and `up` read of the config.
 */
const boxedOver = () => {
	const seen: string[] = [];
	const defined = program({
		name: 'rn',
		commands: [
			{
				name: 'infra',
				description: 'Loaded on demand.',
				group: {
					members: [{ name: 'box', description: 'One box.' }],
					whole: () =>
						group({
							name: 'infra',
							description: 'Loaded on demand.',
							commands: [
								operandGroup({
									name: 'box',
									description: 'One box.',
									operand: {
										metavar: 'BOX',
										value: string({ metavar: 'BOX' }),
									},
									screen: (ctx, running) => {
										seen.push(`screen ${ctx.shown}`);
										return running.run(['infra', 'box', 'b', 'up']);
									},
									commands: [
										leaf({
											name: 'up',
											description: 'Bring it up.',
											plan: () => ({
												readOnly: true,
												run: ctx => {
													seen.push(`up ${ctx.shown}`);
													return 0;
												},
											}),
										}),
									],
									over: ctx => ctx,
								}),
							],
						}),
				},
			},
		],
		session: ({ config: read }) => ({
			context: base => ({ ...base, shown: read().greeting }),
		}),
	});
	return { defined, seen };
};

describe("the root's screen", () => {
	const root = programOver(ctx => {
		ctx.stdout.write(`the root screen ${ctx.shown} yes=${ctx.yes}\n`);
		return 0;
	});

	test("opens on the run of globals alone on a terminal, over the run's context, in place of the builder", async () => {
		for (const argv of [[], ['-q'], ['--yes']])
			expect(await onTerminal(root.defined, argv)).toMatchObject({
				code: 0,
				stdout: 'the root screen in session yes=false\n',
			});
		expect(root.loads).toEqual([]);
	});

	test('opens off no terminal and under no dry run, which list the root', async () => {
		const listed = await runCaptured(root.defined.run, [], {
			load: hermetic(config),
		});
		expect(listed.code).toBe(2);
		expect(listed.stderr).toStartWith('Usage: rn ');
		const dry = await onTerminal(root.defined, ['--dry-run']);
		expect(dry.code).toBe(2);
		expect(dry.stdout).toBe('');
		expect(dry.stderr).toStartWith('Usage: rn ');
	});
});

describe('the running program a screen gets', () => {
	/** A program whose screens act on the handle through `act`. */
	const acting = (
		act: (running: RunningProgram, ctx: Shown) => Promise<number>,
	) => programOver((ctx, running) => act(running, ctx)).defined;

	test('runs an argv in this session, under the globals the run was given, and answers its code', async () => {
		const { defined, loads } = programOver((_ctx, running) =>
			running.run(['infra', 'up']),
		);
		for (const argv of [['--yes'], ['--yes', 'dev']])
			expect(await onTerminal(defined, argv)).toMatchObject({
				code: 3,
				stdout: 'up yes=true in session\n',
			});
		expect(loads).toEqual(['infra', 'infra']);
		expect(
			await onTerminal(
				acting(running => running.run(['dev', 'hello'])),
				['dev'],
			),
		).toMatchObject({
			code: 3,
			stdout: 'hello yes=false in session\n',
		});
	});

	test('knows whether the leaf at a path is built, loading a lazy group for it', async () => {
		const seen: boolean[] = [];
		const ran = await onTerminal(
			acting(async running => {
				for (const path of [
					['dev', 'hello'],
					['dev', 'stop'],
					['dev'],
					['infra', 'up'],
					['infra', 'down'],
					['nope'],
				])
					seen.push(await running.builds(path));
				return 0;
			}),
			[],
		);
		expect(ran.code).toBe(0);
		expect(seen).toEqual([true, false, true, true, false, false]);
	});

	test('knows whether the leaf at a path takes a field the builder would ask for', async () => {
		const seen: boolean[] = [];
		await onTerminal(
			acting(async running => {
				for (const path of [
					['dev', 'start'],
					['dev', 'hello'],
					['dev'],
					['infra', 'up'],
				])
					seen.push(await running.asks(path));
				return 0;
			}),
			['dev'],
		);
		expect(seen).toEqual([true, false, false, false]);
	});

	test('writes the help page or the usage at a path, the root by default, to stderr', async () => {
		const helpOf = async (argv: readonly string[]) =>
			(
				await runCaptured(programOver(() => 0).defined.run, argv, {
					load: hermetic(config),
				})
			).stdout;

		const usageOf = (page: string) =>
			`${page
				.split('\n\n')[0]
				?.split('\n')
				.filter(
					line => line.startsWith('Usage:') || line.startsWith(' '),
				)
				.join('\n')}\n`;

		for (const [path, helpArgv] of [
			[['dev'], ['help', 'dev']],
			[['infra'], ['help', 'infra']],
			[[], ['--help']],
		]) {
			const page = await helpOf(helpArgv);
			const helped = await onTerminal(
				acting(async running => {
					await running.help(path.length === 0 ? undefined : path);
					return 2;
				}),
				[],
			);
			expect(helped).toEqual({ code: 2, stdout: '', stderr: page });
			const used = await onTerminal(
				acting(async running => {
					await running.usage(path.length === 0 ? undefined : path);
					return 2;
				}),
				[],
			);
			expect(used.stderr).toBe(usageOf(page));
		}
	});

	test('opens the builder at a path and runs what it assembles in this session', async () => {
		const built = await drive(
			open((stdin, stderr) =>
				acting(running => running.builder(['dev'])).run(['--yes'], {
					load: hermetic(config),
					stdin,
					stdout: stderr,
					stderr,
				}),
			),
			[shown('❯ hello', ENTER), ...globalSteps({ yes: true })],
		);
		expect(built.result).toBe(3);
		expect(built.screen).toContain('hello yes=true in session');
		expect(built.screen).not.toContain('→ rn');
		const cancelled = await drive(
			open((stdin, stderr) =>
				acting(running => running.builder()).run([], {
					load: hermetic(config),
					stdin,
					stdout: stderr,
					stderr,
				}),
			),
			[shown('❯ dev', ESCAPE)],
		);
		expect(cancelled.result).toBe(0);
	});

	test("reads the config and the globals the loaded tree reads, past an operand its group's route lists by name alone", async () => {
		for (const [globals, shown] of [
			[['--config', configFile], 'from the file'],
			[['-q'], 'hello'],
		] as const) {
			const { defined, seen } = boxedOver();
			expect(
				await onTerminal(defined, [
					'infra',
					'box',
					'--',
					'-s',
					...globals,
				]),
			).toEqual({
				code: 0,
				stdout: '',
				stderr: `→ rn ${globals.join(' ')} infra box b up\n`,
			});
			expect(seen).toEqual([`screen ${shown}`, `up ${shown}`]);
		}
	});
});

/**
 * `rn dev [pick [NAME] | hello]`, `dev`'s screen handing the running
 * program to `request`; `pick`'s planner picks `b` where no name is
 * typed, then writes a line to stderr.
 */
const requesting = (
	request: (running: RunningProgram) => Promise<number>,
) =>
	program({
		name: 'rn',
		globals: { yes: true },
		commands: [
			group({
				name: 'dev',
				description: 'Run it here.',
				screen: (_ctx, running) => request(running),
				commands: [
					saying('hello'),
					leaf({
						name: 'pick',
						description: 'Pick a name.',
						args: object({
							name: optional(argument(string({ metavar: 'NAME' }))),
						}),
						plan: ({ name }, ctx) => {
							if (name === undefined)
								ctx.invocation.splice(
									ctx.invocation.words.length,
									['b'],
									true,
								);
							ctx.err(`picked ${name ?? 'b'}`);
							return { readOnly: true, run: () => 0 };
						},
					}),
				],
			}),
		],
		session: () => ({
			context: base => ({
				...base,
				root: tmpdir(),
				shown: 'in session',
			}),
		}),
	});

describe("a screen's request prints one completed line", () => {
	test("the request's words with the pick spliced in, before the leaf's first line", async () => {
		expect(
			await onTerminal(
				requesting(running => running.run(['dev', 'pick'])),
				['--yes', 'dev'],
			),
		).toEqual({
			code: 0,
			stdout: '',
			stderr: '→ rn --yes dev pick b\npicked b\n',
		});
	});
});

describe("a screen's builder request prints its line first", () => {
	test('before the builder draws, and none for the run its assembly makes', async () => {
		const built = await drive(
			open((stdin, stderr) =>
				requesting(running => running.run(['i', 'dev'])).run(['dev'], {
					load: hermetic(config),
					stdin,
					stdout: stderr,
					stderr,
				}),
			),
			[shown('❯ hello', ENTER), ...globalSteps({ yes: true })],
		);
		expect(built.result).toBe(3);
		expect(built.screen).toStartWith(
			'→ rn i dev\nrn dev: pick a command and fill it in\n',
		);
		expect(built.screen.split('→ rn')).toHaveLength(2);
		expect(built.screen).toEndWith('hello yes=false in session\n');
	});
});

/** A state counting each read of it. */
class Reads {
	count = 0;

	read(): number {
		this.count += 1;
		return this.count;
	}
}

/** Who read the run's state, the run each was handed, and the count. */
interface Read {
	readonly by: string;
	readonly run: ProgramRun<Reads>;
	readonly count: number;
}

/**
 * `rn [dev]`, a kit's program whose state counts its reads: its
 * session reads the state, and the root's and `dev`'s screen, written
 * as the kit's `Screen`, reads it from a key handler a timer runs after
 * the screen's call has returned.
 */
const stated = () => {
	const reads: Read[] = [];
	const kit = cli({
		config,
		state: () => new Reads(),
		session: ({ run }) => ({
			context: base => {
				reads.push({ by: 'session', run, count: run.state.read() });
				return base;
			},
		}),
	});

	const keyed: Types<typeof kit>['Screen'] = (_ctx, _program, run) => {
		const { promise, resolve } = Promise.withResolvers<number>();
		setTimeout(() => {
			reads.push({ by: 'handler', run, count: run.state.read() });
			resolve(0);
		}, 1);
		return promise;
	};

	const defined = kit.program({
		name: 'rn',
		screen: keyed,
		commands: [
			kit.group({
				name: 'dev',
				description: 'Run it here.',
				screen: keyed,
				commands: [
					kit.leaf({
						name: 'hello',
						description: 'Say hello.',
						plan: nothing,
					}),
				],
			}),
		],
	});
	return { defined, reads };
};

describe('a screen is handed its run', () => {
	test("a key handler outside the screen's call reads the outer run and its one state", async () => {
		for (const argv of [[], ['dev']]) {
			const { defined, reads } = stated();
			const stdout = screen();
			const stderr = screen();
			const code = await defined.run(argv, {
				load: hermetic(config),
				stdin: terminal(),
				stdout,
				stderr,
				env: { NO_COLOR: '1' },
			});
			expect(code).toBe(0);
			expect(reads.map(({ by, count }) => [by, count])).toEqual([
				['session', 1],
				['handler', 2],
			]);
			expect(reads[1]?.run).toBe(reads[0]?.run as ProgramRun<Reads>);
		}
	});
});

interface Specced extends Shown {
	readonly spec: Operand<string>;
}

/**
 * `rn spec [SPEC]` over `show --title TITLE`, an unbuilt `log` and
 * `notes`, whose screen acts on the handle through `act`; `spec` a
 * route when `routed`.
 */
const specOver = (
	act: (running: RunningProgram, ctx: Specced) => Promise<number>,
	routed: boolean,
) => {
	const specs = programs(config).over<Specced>();
	const built = programs(config)
		.over<Shown>()
		.operandGroup({
			name: 'spec',
			description: 'Read one spec.',
			operand: {
				metavar: 'SPEC',
				value: string({ metavar: 'SPEC' }),
				spareFor: ['list'],
			},
			commands: [
				specs.leaf({
					name: 'show',
					description: 'Show it.',
					args: object({
						title: option('--title', string({ metavar: 'TITLE' })),
					}),
					plan: ({ title }) => ({
						readOnly: true,
						run: ctx => {
							ctx.out(`${ctx.spec.word} ${title} yes=${ctx.yes}`);
							return 0;
						},
					}),
				}),
				specs.leaf({
					name: 'log',
					description: 'Log it.',
					plan: notBuilt,
				}),
				specs.leaf({
					name: 'list',
					description: 'List them.',
					plan: nothing,
				}),
				specs.group({
					name: 'notes',
					description: 'Its notes.',
					commands: [
						specs.leaf({
							name: 'add',
							description: 'Add one.',
							plan: nothing,
						}),
					],
					screen: (ctx, running) => act(running, ctx),
				}),
			],
			over: (ctx, typed) => ({ ...ctx, spec: typed }),
		});
	return program({
		name: 'rn',
		globals: { yes: true },
		commands: [
			routed
				? {
						name: 'spec',
						description: 'Read one spec.',
						group: {
							operand: { metavar: 'SPEC' },
							whole: () => built,
							members: [
								{ name: 'show', description: 'Show it.' },
								{ name: 'log', description: 'Log it.' },
								{ name: 'list', description: 'List them.' },
								{ name: 'notes', description: 'Its notes.' },
							],
						},
					}
				: built,
		],
		session: () => ({
			context: base => ({ ...base, root: tmpdir(), shown: '' }),
		}),
	});
};

describe.each([false, true])(
	'the running program past an operand, the group routed: %p',
	routed => {
		test('takes operand words in every path it is given', async () => {
			const seen: unknown[] = [];
			const ran = await onTerminal(
				specOver(async (running, ctx) => {
					seen.push(ctx.spec, running.at, running.argv(['spec']));
					for (const path of [
						['spec', 'alpha', 'show'],
						['spec', '--', 'show', 'log'],
						['spec', 'alpha', 'notes'],
						['spec', 'alpha', 'nope'],
					])
						seen.push(await running.builds(path));
					for (const path of [
						['spec', 'alpha', 'show'],
						['spec', '--', 'show', 'log'],
						['spec', 'log'],
						['spec', 'list'],
					])
						seen.push(await running.asks(path));
					return running.run(['spec', 'beta', 'show', '--title', 'b']);
				}, routed),
				['--yes', 'spec', 'alpha', 'notes'],
			);
			expect(ran).toEqual({
				code: 0,
				stdout: 'beta b yes=true\n',
				stderr: '→ rn --yes spec beta show --title b\n',
			});
			expect(seen).toEqual([
				{ word: 'alpha', value: 'alpha' },
				['spec', 'alpha', 'notes'],
				['--yes', 'spec'],
				true,
				false,
				true,
				false,
				true,
				false,
				true,
				false,
			]);
		});
	},
);
