import { describe, expect, test } from 'bun:test';

import { object, or } from '@optique/core/constructs';
import { map, optional, withDefault } from '@optique/core/modifiers';
import { argument, command, option } from '@optique/core/primitives';
import { choice, string } from '@optique/core/valueparser';
import { z } from 'zod';

import { hermetic, runCaptured } from '../../testing/index.ts';
import { computed, secret } from '../command.ts';
import type {
	Command,
	Context,
	GroupManifest,
	Operand,
} from '../command.ts';
import { defineConfig, verbatim } from '../config.ts';
import { describeProgram } from '../help/describe.ts';
import type {
	FieldDescription,
	LeafDescription,
	ProgramDescription,
} from '../help/describe.ts';
import { Failure, Refusal, UsageError } from '../errors.ts';
import { EXIT_CODES } from '../exit.ts';
import { programs } from './programs.ts';
import { fixture, LOADS, nothing, run, session } from './fixture.ts';
import { operandProgram, runOf } from './operands.ts';

const ROOT_DESCRIPTION = 'The checkout a run works in.';

const CONFIG_DESCRIPTION =
	'The config file, over the default locations.';

const VARIABLES = [
	{ name: 'PR_CONFIG', description: CONFIG_DESCRIPTION },
	{ name: 'PR_ROOT', description: ROOT_DESCRIPTION, key: 'root' },
	{ name: 'PR_REMOTE', key: 'remote' },
];

const EXITS = [
	{ code: 0, means: 'landed' },
	{ code: 3, means: 'held' },
];

const GLOBALS: [FieldDescription, ...FieldDescription[]] = [
	{
		kind: 'flag',
		names: ['--dry-run'],
		description: 'Print what would run and run nothing.',
		required: false,
	},
	{
		kind: 'flag',
		names: ['--config'],
		metavar: 'FILE',
		description: CONFIG_DESCRIPTION,
		required: false,
	},
	{
		kind: 'flag',
		names: ['-q', '--quiet'],
		description: 'Log errors only.',
		required: false,
	},
	{
		kind: 'flag',
		names: ['-v', '--verbose'],
		description: 'Be more verbose. Can be repeated.',
		required: false,
		repeats: true,
	},
	{
		kind: 'flag',
		names: ['-h', '--help'],
		description: 'Show help information.',
		required: false,
	},
];

const JSON_GLOBAL: FieldDescription = {
	kind: 'flag',
	names: ['--json'],
	description: 'Print the result alone, as JSON.',
	required: false,
};

const BUILDER_LEAF: LeafDescription<never> = {
	path: ['i'],
	spelling: 'pr i',
	description: 'Build a command interactively, at a group.',
	built: true,
	core: true,
	fields: [
		{
			kind: 'argument',
			metavar: 'GROUP',
			description: 'The group to build a command at.',
			required: false,
			repeats: true,
		},
	],
	effects: {},
};

const COMPLETION_DESCRIPTION =
	'Generate shell completion script or provide completions.';

const COMPLETION_LEAF: LeafDescription<never> = {
	path: ['completion'],
	spelling: 'pr completion',
	description: COMPLETION_DESCRIPTION,
	built: true,
	core: true,
	fields: [
		{
			kind: 'argument',
			metavar: 'SHELL',
			description:
				'Shell type (bash, fish, nu, pwsh, zsh). Generate completion script when used alone, or provide completions when followed by arguments.',
			required: false,
		},
		{
			kind: 'argument',
			metavar: 'ARG',
			description:
				"Command line arguments for completion suggestions (used by shell integration; you usually don't need to provide this).",
			required: false,
			repeats: true,
		},
	],
	effects: {},
};

// Typed loosely, as a constant an author builds apart from the leaf is.
const APPENDS_BRANCH = {
	record: 'branch',
	mode: 'appends',
} as const;

const REMOVES_BRANCH = {
	record: 'branch' as const,
	mode: 'removes' as const,
	internal: 'x',
};

const [DRY_RUN, ...AFTER_DRY_RUN] = GLOBALS;

interface StageContext extends Context {
	readonly stage: Operand<string>;
}

const prConfig = defineConfig({
	name: 'pr',
	envPrefix: 'PR_',
	schema: z
		.strictObject({
			root: z.string().optional(),
			remote: z.string().optional(),
		})
		.prefault({}),
	variables: {
		ROOT: {
			path: ['root'],
			read: verbatim,
			description: ROOT_DESCRIPTION,
		},
		REMOTE: { path: ['remote'], read: verbatim },
	},
});

const { leaf, group, operandGroup, notBuilt, program } = programs(
	prConfig,
).over<Context, 'branch'>();

const envs = programs(prConfig).over<StageContext, 'branch'>();

const members = [
	leaf({
		name: 'land',
		description: 'Land it.',
		args: object({
			branch: argument(string({ metavar: 'BRANCH' }), {
				description: [{ type: 'text', text: 'The branch to land.' }],
			}),
			mode: withDefault(
				option('-m', '--mode', choice(['merge', 'squash']), {
					description: [{ type: 'text', text: 'How it lands.' }],
				}),
				'merge',
			),
			onto: optional(option('--onto', string({ metavar: 'BASE' }))),
			token: withDefault(
				option('--token', string({ metavar: 'TOKEN' })),
				'PLACEHOLDER-DEFAULT',
			),
			// A choice is a secret by its author's mark alone.
			apiKey: secret(
				withDefault(
					option(
						'--api-key',
						choice(['k-one', 'k-two'], { metavar: 'KEY' }),
					),
					'k-one',
				),
			),
		}),
		effects: { writes: [APPENDS_BRANCH, REMOVES_BRANCH] },
		plan: nothing,
	}),
	group({
		name: 'stack',
		description: 'Work on a stack.',
		commands: [
			leaf({
				name: 'move',
				description: 'Move it.',
				plan: notBuilt,
			}),
		],
	}),
	operandGroup({
		name: 'env',
		description: 'Work in one environment.',
		operand: {
			metavar: 'ENV',
			value: choice(['dev', 'prod'], { metavar: 'ENV' }),
			description: 'The environment.',
		},
		commands: [
			envs.leaf({
				name: 'deploy',
				description: 'Deploy to it.',
				plan: nothing,
			}),
		],
		over: (ctx, typed) => ({ ...ctx, stage: typed }),
	}),
];

const pr = program({
	name: 'pr',
	globals: { json: true },
	exits: EXITS,
	commands: members,
	session,
});

const runPr = (argv: readonly string[]) =>
	runCaptured(pr.run, argv, { load: hermetic(prConfig) });

const metavarOf = (field: FieldDescription): string =>
	field.kind === 'passthrough' ? '' : (field.metavar ?? '');

const jsonOf = <V>(value: V): V =>
	JSON.parse(JSON.stringify(value)) as V;

/** A `pr` whose `stack move` route throws `thrown` as it loads. */
const brokenBy = (thrown: Error) =>
	program({
		name: 'pr',
		commands: [
			leaf({ name: 'land', description: 'Land it.', plan: nothing }),
			{
				name: 'stack',
				description: 'Work on a stack.',
				group: {
					members: [{ name: 'move', description: 'Move it.' }],
					whole: () =>
						group({
							name: 'stack',
							description: 'Work on a stack.',
							commands: [
								{
									name: 'move',
									description: 'Move it.',
									load: () => {
										throw thrown;
									},
								},
							],
						}),
				},
			},
		],
		session,
	});

describe('describeProgram', () => {
	test('the whole tree of a program is its name, exits, variables, globals and every leaf', async () => {
		const described = await describeProgram(pr);
		expect(described).toEqual({
			version: 1,
			name: 'pr',
			exits: EXITS,
			variables: VARIABLES,
			globals: [DRY_RUN, JSON_GLOBAL, ...AFTER_DRY_RUN],
			groups: [
				{
					path: ['stack'],
					description: 'Work on a stack.',
					screen: false,
				},
				{
					path: ['env'],
					description: 'Work in one environment.',
					screen: false,
				},
			],
			leaves: [
				{
					path: ['land'],
					spelling: 'pr land',
					description: 'Land it.',
					built: true,
					fields: [
						{
							kind: 'flag',
							names: ['-m', '--mode'],
							metavar: 'TYPE',
							description: 'How it lands.',
							choices: ['merge', 'squash'],
							default: 'merge',
							required: false,
						},
						{
							kind: 'flag',
							names: ['--onto'],
							metavar: 'BASE',
							required: false,
						},
						{
							kind: 'flag',
							names: ['--token'],
							metavar: 'TOKEN',
							required: false,
							secret: true,
						},
						{
							kind: 'flag',
							names: ['--api-key'],
							metavar: 'KEY',
							required: false,
							secret: true,
						},
						// Optique documents a leaf's options ahead of its arguments.
						{
							kind: 'argument',
							metavar: 'BRANCH',
							description: 'The branch to land.',
							required: true,
						},
					],
					effects: {
						writes: [
							{ record: 'branch', mode: 'appends' },
							{ record: 'branch', mode: 'removes' },
						],
					},
				},
				{
					path: ['stack', 'move'],
					spelling: 'pr stack move',
					description: 'Move it.',
					built: false,
					fields: [],
				},
				{
					path: ['env', 'deploy'],
					spelling: 'pr env <ENV> deploy',
					description: 'Deploy to it.',
					built: true,
					fields: [
						{
							kind: 'operand',
							metavar: 'ENV',
							group: ['env'],
							verbs: ['deploy'],
							description: 'The environment.',
							choices: ['dev', 'prod'],
							required: false,
						},
					],
				},
				BUILDER_LEAF,
				COMPLETION_LEAF,
			],
		});
		const printed = JSON.stringify(described);
		for (const withheld of [
			'PLACEHOLDER-DEFAULT',
			'k-one',
			'k-two',
			'internal',
		])
			expect(printed).not.toContain(withheld);
		expect(Object.keys(described)[0]).toBe('version');
	});

	test('the whole tree holds the further keys, each new under version 1, as help --json prints them', async () => {
		const keyed = program({
			name: 'pr',
			brief: 'Lands branches.',
			description: 'Every way a branch lands.',
			commands: [
				// A leaf takes an alias only as Optique's own command.
				command(
					'find',
					map(
						or(
							object({
								id: option('--by-id', string({ metavar: 'ID' }), {
									description: [{ type: 'text', text: 'By its id.' }],
								}),
							}),
							object({
								name: option('--by-name', string({ metavar: 'NAME' })),
							}),
						),
						(): Command<Context, 'branch'> => ({ plan: nothing }),
					),
					{
						aliases: ['f'],
						description: [{ type: 'text', text: 'Find one.' }],
					},
				),
				operandGroup({
					name: 'env',
					aliases: ['e'],
					description: 'Work in one environment.',
					operand: {
						metavar: 'ENV',
						value: string({ metavar: 'ENV' }),
						description: 'The environment.',
					},
					screen: () => 0,
					commands: [
						envs.leaf({
							name: 'deploy',
							description: 'Deploy to it.',
							plan: nothing,
						}),
						envs.group({
							name: 'logs',
							description: 'Read its logs.',
							commands: [
								envs.leaf({
									name: 'tail',
									description: 'Follow them.',
									plan: nothing,
								}),
							],
						}),
					],
					over: (ctx, typed) => ({ ...ctx, stage: typed }),
				}),
			],
			session,
		});
		const described = await describeProgram(keyed);
		const { stdout } = await runCaptured(
			keyed.run,
			['help', '--json'],
			{
				load: hermetic(prConfig),
			},
		);
		expect(JSON.parse(stdout)).toEqual(jsonOf(described));

		const operand: FieldDescription = {
			kind: 'operand',
			metavar: 'ENV',
			group: ['env'],
			// A leaf below the group needs the `--` as a verb does.
			verbs: ['deploy', 'logs', 'tail'],
			description: 'The environment.',
			required: false,
		};
		expect(described).toEqual({
			version: 1,
			name: 'pr',
			brief: 'Lands branches.',
			description: 'Every way a branch lands.',
			exits: EXIT_CODES.map(({ code, means }) => ({ code, means })),
			variables: VARIABLES,
			globals: GLOBALS,
			groups: [
				{
					path: ['env'],
					description: 'Work in one environment.',
					aliases: ['e'],
					screen: true,
				},
				{
					path: ['env', 'logs'],
					description: 'Read its logs.',
					screen: false,
				},
			],
			leaves: [
				{
					path: ['find'],
					spelling: 'pr find',
					description: 'Find one.',
					built: true,
					aliases: ['f'],
					fields: [
						{
							kind: 'flag',
							names: ['--by-id'],
							metavar: 'ID',
							description: 'By its id.',
							required: false,
						},
						{
							kind: 'flag',
							names: ['--by-name'],
							metavar: 'NAME',
							required: false,
						},
					],
				},
				{
					path: ['env', 'deploy'],
					spelling: 'pr env <ENV> deploy',
					description: 'Deploy to it.',
					built: true,
					fields: [operand],
				},
				{
					path: ['env', 'logs', 'tail'],
					spelling: 'pr env <ENV> logs tail',
					description: 'Follow them.',
					built: true,
					fields: [operand],
				},
				BUILDER_LEAF,
				COMPLETION_LEAF,
			],
		});

		// Built by hand as before these keys, each type still checks.
		const byHand: ProgramDescription = {
			version: 1,
			name: 'pr',
			exits: [],
			variables: [{ name: 'PR_HOME' }],
			globals: [],
			leaves: [
				{
					path: ['env', 'deploy'],
					spelling: 'pr env <ENV> deploy',
					description: 'Deploy to it.',
					built: true,
					fields: [{ kind: 'operand', metavar: 'ENV', required: true }],
				},
			],
		};
		const manifest: GroupManifest = {
			name: 'env',
			description: 'Work in one environment.',
			leaves: { deploy: 'Deploy to it.' },
		};
		expect([byHand.groups, manifest.built]).toEqual([
			undefined,
			undefined,
		]);
	});

	test('the whole tree shares no list with the program: a change to what it answered reaches no later answer', async () => {
		const first = await describeProgram(fixture);
		expect(first.exits).not.toBe(EXIT_CODES);
		(first.exits as unknown[]).length = 0;
		(first.variables as unknown[]).length = 0;
		const again = await describeProgram(fixture);
		expect(again.exits).toEqual(EXIT_CODES);
		expect(again.variables).toHaveLength(3);
	});

	test('the whole tree and the text page of a leaf both withhold a secret default', async () => {
		for (const argv of [
			['help', 'land'],
			['land', '--help'],
		]) {
			const { stdout } = await runPr(argv);
			expect(stdout).toContain('--token TOKEN');
			expect(stdout).toContain('--api-key KEY');
			expect(stdout).toContain('["merge"]');
			for (const withheld of ['PLACEHOLDER-DEFAULT', 'k-one'])
				expect(stdout).not.toContain(withheld);
		}
	});

	test('the whole tree withholds what an author marked a secret, whatever its name, and runs no computed default to describe it', async () => {
		let computes = 0;

		const base = () => {
			computes++;
			return 'main';
		};

		const plans: unknown[] = [];
		const marked = program({
			name: 'mk',
			commands: [
				leaf({
					name: 'send',
					description: 'Send it.',
					args: object({
						phrase: secret(
							withDefault(
								option('-w', '--with', choice(['w-one', 'w-two'])),
								'w-one',
							),
						),
						onto: computed(
							option('--onto', string({ metavar: 'BASE' })),
							base,
							'the current branch',
						),
						depth: computed(option('--depth', string()), () => '1'),
						// A literal default under a computed one stays its own.
						pair: computed(
							object({
								left: option('--left', string()),
								right: withDefault(option('--right', string()), 'lit'),
							}),
							() => ({ left: 'l', right: 'r' }),
						),
					}),
					plan: asked => {
						plans.push(asked);
						return nothing();
					},
				}),
			],
			session,
		});
		const sent = (await describeProgram(marked)).leaves.find(
			({ spelling }) => spelling === 'mk send',
		);
		expect(sent?.fields).toEqual([
			{
				kind: 'flag',
				names: ['-w', '--with'],
				metavar: 'TYPE',
				required: false,
				secret: true,
			},
			{
				kind: 'flag',
				names: ['--onto'],
				metavar: 'BASE',
				required: false,
				computed: true,
			},
			{
				kind: 'flag',
				names: ['--depth'],
				metavar: 'STRING',
				required: false,
				computed: true,
			},
			{
				kind: 'flag',
				names: ['--left'],
				metavar: 'STRING',
				required: false,
			},
			{
				kind: 'flag',
				names: ['--right'],
				metavar: 'STRING',
				default: 'lit',
				required: false,
			},
		]);
		const page = await runCaptured(marked.run, ['send', '--help'], {
			load: hermetic(prConfig),
		});
		expect(page.stdout).toContain('the current branch');
		expect(page.stdout).toContain('[computed]');
		for (const withheld of ['w-one', 'w-two', 'main'])
			expect(page.stdout).not.toContain(withheld);
		expect(computes).toBe(0);
		await runCaptured(marked.run, ['send'], {
			load: hermetic(prConfig),
		});
		expect(plans).toEqual([
			{
				phrase: 'w-one',
				onto: 'main',
				depth: '1',
				pair: { left: 'l', right: 'r' },
			},
		]);
		expect(computes).toBeGreaterThan(0);
	});

	test('the whole tree loads every route once and reads each leaf from what it loaded', async () => {
		LOADS.length = 0;
		const described = await describeProgram(fixture);
		expect(LOADS).toEqual(['infra']);
		expect(described.name).toBe('fx');
		expect(described.exits).toEqual(EXIT_CODES);
		expect(
			described.leaves.map(({ spelling, effects }) => [
				spelling,
				effects,
			]),
		).toEqual([
			[
				'fx infra up',
				{
					reads: ['config'],
					writes: [{ record: 'service', mode: 'appends' }],
				},
			],
			[
				'fx infra down',
				{ writes: [{ record: 'service', mode: 'removes' }] },
			],
			[
				'fx dev start',
				{
					reads: ['config'],
					writes: [{ record: 'service', mode: 'replaces' }],
				},
			],
			[
				'fx dev stop',
				{ writes: [{ record: 'service', mode: 'removes' }] },
			],
			['fx doctor', { reads: ['config', 'service'] }],
			['fx i', {}],
			['fx completion', {}],
		]);
		expect(described.globals).toEqual(GLOBALS);
		expect(described.leaves[0]?.fields).toEqual([
			{
				kind: 'flag',
				names: ['-e', '--env'],
				metavar: 'ENV',
				description: 'The environment it works in.',
				required: true,
			},
		]);
	});

	test('the whole tree lists completion as the root page does, and its fields as completion --help does', async () => {
		const { stdout } = await runPr(['--help']);
		expect(stdout).toMatch(
			new RegExp(`^ +completion +${COMPLETION_DESCRIPTION}$`, 'm'),
		);
		// Optique's own page is the source: the description is a copy.
		const page = (await runPr(['completion', '--help'])).stdout
			.replaceAll('"', '')
			.split('\n');
		const { fields } = COMPLETION_LEAF;
		const usage = fields.map(field =>
			field.repeats === true
				? `[${metavarOf(field)}...]`
				: `[${metavarOf(field)}]`,
		);
		expect(page).toContain(`Usage: pr completion ${usage.join(' ')}`);
		expect(
			page
				.filter(line => /^ {2}[A-Z]+ {2,}/.test(line))
				.map(line => line.trim().replace(/ {2,}/, '  ')),
		).toEqual(
			fields.map(
				field => `${metavarOf(field)}  ${field.description ?? ''}`,
			),
		);
	});

	test('the whole tree prints as one JSON object for help --json where the program declares no --json', async () => {
		const { code, stdout, stderr } = await run(['help', '--json']);
		expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
		expect(stdout.trimEnd().split('\n')).toHaveLength(1);
		expect(JSON.parse(stdout)).toEqual(
			jsonOf(await describeProgram(fixture)),
		);
	});

	test('the whole tree prints for help --json where the program declares --json too, a global before it or after', async () => {
		const whole = jsonOf(await describeProgram(pr));
		for (const argv of [
			['help', '--json'],
			['-v', 'help', '--json'],
			['help', '--json', '--config', 'none.toml'],
		]) {
			const { code, stdout } = await runPr(argv);
			expect(code).toBe(0);
			expect(JSON.parse(stdout)).toEqual(whole);
		}
	});

	test('the whole tree is cut to the leaves of the command help <command path> --json names', async () => {
		const operands = operandProgram();
		const { code, stdout } = await runOf(operands)([
			'help',
			'spec',
			'x',
			'--json',
		]);
		expect(code).toBe(0);
		const whole = await describeProgram(operands);
		const described = JSON.parse(stdout) as typeof whole;
		expect(described.leaves.map(({ spelling }) => spelling)).toEqual([
			'fx spec <SPEC> show',
			'fx spec <SPEC> status',
			'fx spec <SPEC> task <TASK> claim',
			'fx spec <SPEC> task <TASK> log',
			'fx spec <SPEC> notes add',
		]);
		expect(described).toEqual(
			jsonOf({
				...whole,
				groups: whole.groups?.filter(({ path }) => path[0] === 'spec'),
				leaves: whole.leaves.filter(({ path }) => path[0] === 'spec'),
			}),
		);
		expect(
			described.leaves
				.find(found => found.spelling.endsWith('log'))
				?.fields.filter(({ kind }) => kind === 'operand'),
		).toEqual([
			{
				kind: 'operand',
				metavar: 'SPEC',
				group: ['spec'],
				verbs: [
					'show',
					'status',
					'task',
					'notes',
					'claim',
					'log',
					'add',
				],
				description: 'The spec.',
				required: false,
			},
		]);
		// `log` is spared its group's operand, as the builder asks none of it.
		expect(
			described.leaves
				.find(found => found.spelling.endsWith('claim'))
				?.fields.filter(({ kind }) => kind === 'operand')
				.map(metavarOf),
		).toEqual(['SPEC', 'TASK']);
	});

	test('the whole tree loads a route on the path of help <path> --json once', async () => {
		LOADS.length = 0;
		const { code, stdout } = await run([
			'help',
			'infra',
			'up',
			'--json',
		]);
		expect(code).toBe(0);
		expect(LOADS).toEqual(['infra']);
		expect(
			(JSON.parse(stdout) as ProgramDescription).leaves.map(
				({ spelling }) => spelling,
			),
		).toEqual(['fx infra up']);
	});

	test('the whole tree is cut to one leaf by help <leaf> --json, which loads no route off its path', async () => {
		LOADS.length = 0;
		const { code, stdout } = await run(['help', 'doctor', '--json']);
		expect(code).toBe(0);
		expect(LOADS).toEqual([]);
		const { leaves } = JSON.parse(stdout) as { leaves: unknown[] };
		expect(leaves).toEqual(
			jsonOf(
				(await describeProgram(fixture)).leaves.filter(
					({ path }) => path[0] === 'doctor',
				),
			),
		);
		expect(leaves).toHaveLength(1);
	});

	test('the whole tree is left to help as it was for a path that names no command', async () => {
		const { code, stdout } = await run(['help', 'nowhere', '--json']);
		expect({ code, stdout }).toEqual({
			code: 2,
			stdout:
				'{"error":"no command matches nowhere","detail":["Records a command reads or writes: config, service"],"try":["fx help --all"]}\n',
		});
	});

	test('the whole tree is not asked by a --json after --, as an option value, beside an unknown option, or by a leaf run', async () => {
		LOADS.length = 0;
		for (const argv of [
			['help', '--', '--json'],
			['help', '--config', '--json'],
			['help', '--bogus', '--json'],
		]) {
			const { stdout } = await run(argv);
			expect(stdout).not.toContain('"leaves"');
		}
		expect(LOADS).toEqual([]);
		const ran = await runPr([
			'--dry-run',
			'--json',
			'env',
			'dev',
			'deploy',
		]);
		expect({ code: ran.code, stdout: ran.stdout }).toEqual({
			code: 0,
			stdout: '',
		});
	});

	test('the whole tree fails naming the route whose loader throws', async () => {
		const broken = brokenBy(new Error('no such module'));
		await expect(describeProgram(broken)).rejects.toThrow(
			'stack move does not load: no such module',
		);
		for (const argv of [
			['help', '--json'],
			['help', 'stack', '--json'],
			['help', 'stack', 'move', '--json'],
		]) {
			const { code, stdout, stderr } = await runCaptured(
				brokenBy(new Error('no such module')).run,
				argv,
				{ load: hermetic(prConfig) },
			);
			expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
			expect(stderr).toContain(
				'stack move does not load: no such module',
			);
		}
	});

	test('the whole tree fails as the refusal a loader throws, its exit code and what to try kept', async () => {
		const broken = brokenBy(
			new Refusal('no checkout', { try: ['pr land'] }),
		);
		const thrown = await describeProgram(broken).catch(
			(error: unknown) => error,
		);
		expect(thrown).toBeInstanceOf(Refusal);
		expect(thrown).toMatchObject({
			message: 'stack move does not load: no checkout',
			exitCode: 2,
			try: ['pr land'],
		});
		const { code, stdout, stderr } = await runCaptured(
			broken.run,
			['help', '--json'],
			{ load: hermetic(prConfig) },
		);
		expect({ code, stdout }).toEqual({ code: 2, stdout: '' });
		expect(stderr).toContain('stack move does not load: no checkout');
		expect(stderr).toContain('Try: pr land');
		const off = await runCaptured(
			broken.run,
			['help', 'land', '--json'],
			{ load: hermetic(prConfig) },
		);
		expect(off.code).toBe(0);
	});

	test('the whole tree fails as the very error a loader throws, its class and its cause kept', async () => {
		class Held extends Refusal {}

		const root = new Error('offline');
		for (const thrown of [
			new Held('no checkout', { code: 3 }),
			new UsageError('no such stack'),
			new Failure('port busy', { cause: root }),
		]) {
			const caught = await describeProgram(brokenBy(thrown)).catch(
				(error: unknown) => error,
			);
			expect(caught).toBe(thrown);
			expect(thrown.message).toStartWith('stack move does not load: ');
		}
		expect(root.message).toBe('offline');
	});

	test('a program copied field by field is refused with a TypeError', async () => {
		const thrown = await describeProgram({ ...pr }).catch(
			(error: unknown) => error,
		);
		expect(thrown).toBeInstanceOf(TypeError);
		expect(thrown).toMatchObject({
			message: expect.stringContaining('A copy or a wrapper'),
		});
	});
});

describe('the variables', () => {
	test('the variables a program reads close the root page, each under its full name with its description', async () => {
		const { stdout } = await runPr(['--help']);
		// Optique pads a name that has no description.
		const page = stdout
			.split('\n')
			.map(line => line.trimEnd())
			.join('\n');
		expect(page).toContain(
			[
				'Variables:',
				`  PR_CONFIG                   ${CONFIG_DESCRIPTION}`,
				`  PR_ROOT                     ${ROOT_DESCRIPTION}`,
				'  PR_REMOTE',
				'',
				'Every command: pr help --all, or as JSON: pr help --json',
				'',
				'Find a command: pr help <word>',
				'',
				'Exit codes: 0 landed; 3 held.',
			].join('\n'),
		);
		expect(stdout.indexOf('Flags:')).toBeLessThan(
			stdout.indexOf('Variables:'),
		);
		for (const argv of [['help'], ['-v', '--help']])
			expect((await runPr(argv)).stdout).toBe(stdout);
		expect((await runPr(['help', '-v'])).stdout).toContain(
			'Variables:',
		);
	});

	test('the variables a program reads are listed on no page but the root', async () => {
		for (const argv of [
			['stack', '--help'],
			['help', 'land'],
			['help', '-v', 'stack'],
		])
			expect((await runPr(argv)).stdout).not.toContain('Variables:');
		expect((await runPr([])).stderr).toContain('Variables:');
	});

	test('the variables a program reads are in the JSON as on the page', async () => {
		const { stdout } = await runPr(['help', '--json']);
		expect(
			(JSON.parse(stdout) as { variables: unknown }).variables,
		).toEqual(VARIABLES);
	});

	test('the variables a program reads are none over a config built by hand that lists none', async () => {
		const { variables: _, ...bare } = prConfig;
		const built = programs(bare).over();
		const plain = built.program({
			name: 'pr',
			commands: [
				built.leaf({
					name: 'land',
					description: 'Land it.',
					plan: nothing,
				}),
			],
			session,
		});
		expect((await describeProgram(plain)).variables).toEqual([]);
		const { stdout } = await runCaptured(plain.run, ['--help'], {
			load: hermetic(bare),
		});
		expect(stdout).toContain('Exit codes:');
		expect(stdout).not.toContain('Variables:');
	});
});
