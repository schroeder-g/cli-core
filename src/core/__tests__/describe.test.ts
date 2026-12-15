import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { optional, withDefault } from '@optique/core/modifiers';
import { argument, option } from '@optique/core/primitives';
import { choice, string } from '@optique/core/valueparser';
import { z } from 'zod';

import { hermetic, runCaptured } from '../../testing/index.ts';
import type { Context, Route } from '../command.ts';
import { defineConfig, verbatim } from '../config.ts';
import { describeProgram } from '../describe.ts';
import type { FieldDescription } from '../describe.ts';
import { EXIT_CODES } from '../exit.ts';
import { commands } from '../program.ts';
import { manifestAt } from '../routes.ts';
import { fixture, run } from './fixture.ts';
import { operandProgram, runOf } from './operands.ts';

const ROOT_DESCRIPTION = 'The checkout a run works in.';

const VARIABLES = [
	{
		name: 'PR_CONFIG',
		description: 'The config file, over the default location.',
	},
	{ name: 'PR_ROOT', description: ROOT_DESCRIPTION },
	{ name: 'PR_REMOTE' },
];

const EXITS = [
	{ code: 0, means: 'landed' },
	{ code: 3, means: 'held' },
];

const GLOBALS: FieldDescription[] = [
	{
		kind: 'option',
		names: ['--dry-run'],
		description: 'Print what would run and run nothing.',
		required: false,
	},
	{
		kind: 'option',
		names: ['--config'],
		metavar: 'FILE',
		description: 'The config file, over the default locations.',
		required: false,
	},
	{
		kind: 'option',
		names: ['-q', '--quiet'],
		description: 'Log errors only.',
		required: false,
	},
	{
		kind: 'option',
		names: ['-v', '--verbose'],
		description: 'Be more verbose. Can be repeated.',
		required: false,
	},
];

const JSON_GLOBAL: FieldDescription = {
	kind: 'option',
	names: ['--json'],
	description: 'Print the result alone, as JSON.',
	required: false,
};

const [DRY_RUN, ...AFTER_DRY_RUN] = GLOBALS;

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

const { leaf, group, notBuilt, program } = commands(prConfig).over<
	Context,
	'branch'
>();

const nothing = () => ({ steps: [] });

const session = () => ({
	context: (base: Context) => ({ ...base, root: process.cwd() }),
});

const pr = program({
	name: 'pr',
	globals: { json: true },
	exits: EXITS,
	commands: [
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
			}),
			effects: { writes: [{ record: 'branch', mode: 'removes' }] },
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
	],
	session,
});

const runPr = (argv: readonly string[]) =>
	runCaptured(pr.run, argv, { load: hermetic(prConfig) });

const jsonOf = <V>(value: V): V =>
	JSON.parse(JSON.stringify(value)) as V;

describe('describeProgram', () => {
	test('the whole tree of a program is its name, exits, variables and every leaf', async () => {
		expect(await describeProgram(pr)).toEqual({
			name: 'pr',
			exits: EXITS,
			variables: VARIABLES,
			leaves: [
				{
					path: ['land'],
					spelling: 'pr land',
					description: 'Land it.',
					built: true,
					fields: [
						{
							kind: 'option',
							names: ['-m', '--mode'],
							metavar: 'TYPE',
							description: 'How it lands.',
							choices: ['merge', 'squash'],
							default: 'merge',
							required: false,
						},
						{
							kind: 'option',
							names: ['--onto'],
							metavar: 'BASE',
							description: '',
							required: false,
						},
						// Optique documents a leaf's options ahead of its arguments.
						{
							kind: 'argument',
							names: [],
							metavar: 'BRANCH',
							description: 'The branch to land.',
							required: true,
						},
						DRY_RUN,
						JSON_GLOBAL,
						...AFTER_DRY_RUN,
					],
					effects: { writes: [{ record: 'branch', mode: 'removes' }] },
				},
				{
					path: ['stack', 'move'],
					spelling: 'pr stack move',
					description: 'Move it.',
					built: false,
					fields: [DRY_RUN, JSON_GLOBAL, ...AFTER_DRY_RUN],
				},
			],
		});
	});

	test('the whole tree loads every route once and reads each leaf from what it loaded', async () => {
		const described = await describeProgram(fixture);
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
			['fx dev stop', { writes: ['service'] }],
			['fx doctor', { reads: ['config', 'service'] }],
		]);
		expect(described.leaves[0]?.fields).toEqual([
			{
				kind: 'option',
				names: ['-e', '--env'],
				metavar: 'ENV',
				description: '',
				required: true,
			},
			...GLOBALS,
		]);
	});

	test('the whole tree prints as one JSON object for help --json where the program declares no --json', async () => {
		const { code, stdout, stderr } = await run(['help', '--json']);
		expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
		expect(stdout.trimEnd().split('\n')).toHaveLength(1);
		expect(JSON.parse(stdout)).toEqual(
			jsonOf(await describeProgram(fixture)),
		);
	});

	test('the whole tree prints for help --json where the program declares --json too', async () => {
		const { code, stdout } = await runPr(['help', '--json']);
		expect(code).toBe(0);
		expect(JSON.parse(stdout)).toEqual(
			jsonOf(await describeProgram(pr)),
		);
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
				leaves: whole.leaves.filter(({ path }) => path[0] === 'spec'),
			}),
		);

		const operandsOf = (spelling: string) =>
			described.leaves
				.find(found => found.spelling === spelling)
				?.fields.filter(({ kind }) => kind === 'operand');

		expect(operandsOf('fx spec <SPEC> task <TASK> log')).toEqual([
			{
				kind: 'operand',
				names: [],
				metavar: 'SPEC',
				description: 'The spec.',
				required: true,
			},
			{
				kind: 'operand',
				names: [],
				metavar: 'TASK',
				description: 'The task.',
				required: false,
			},
		]);
		expect(
			operandsOf('fx spec <SPEC> task <TASK> claim')?.map(
				({ required }) => required,
			),
		).toEqual([true, true]);
	});

	test('the whole tree is left to help as it was for a path that names no command', async () => {
		const { code, stdout } = await run(['help', 'nowhere', '--json']);
		expect({ code, stdout }).toEqual({ code: 2, stdout: '' });
	});

	test('the whole tree is not asked by a --json after --, or by a leaf run', async () => {
		const quoted = await runPr(['help', '--', '--json']);
		expect(quoted.stdout).not.toStartWith('{');
		const ran = await runPr(['--dry-run', '--json', 'stack', 'move']);
		expect(ran.stdout).not.toContain('"leaves"');
	});

	test('the whole tree fails naming the route whose loader throws', async () => {
		const broken = program({
			name: 'pr',
			commands: [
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
											throw new Error('no such module');
										},
									},
								],
							}),
					},
				},
			],
			session,
		});
		expect(describeProgram(broken)).rejects.toThrow(
			'stack move does not load: no such module',
		);
		const { code, stdout } = await runCaptured(
			broken.run,
			['help', '--json'],
			{ load: hermetic(prConfig) },
		);
		expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
	});

	test('a program copied field by field is refused', () => {
		expect(describeProgram({ ...pr })).rejects.toThrow(
			'describeProgram takes what program() answered',
		);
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
				'  PR_CONFIG                   The config file, over the default location.',
				`  PR_ROOT                     ${ROOT_DESCRIPTION}`,
				'  PR_REMOTE',
				'',
				'Exit codes: 0 landed; 3 held.',
			].join('\n'),
		);
		expect(stdout.indexOf('Flags:')).toBeLessThan(
			stdout.indexOf('Variables:'),
		);
		expect((await runPr(['help'])).stdout).toBe(stdout);
	});

	test('the variables a program reads are listed on no page but the root', async () => {
		for (const argv of [
			['stack', '--help'],
			['help', 'land'],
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
});

describe('manifestAt', () => {
	const leafRoute = (name: string, unbuilt?: true): Route<never> => ({
		name,
		description: `Does ${name}.`,
		...(unbuilt === undefined ? {} : { unbuilt }),
		load: () => {
			throw new Error('never loaded');
		},
	});

	const whole = () => {
		throw new Error('never loaded');
	};

	const ROUTES: Route<never>[] = [
		{
			name: 'ship',
			description: 'Ship it.',
			group: {
				whole,
				members: [
					leafRoute('now'),
					leafRoute('later', true),
					{
						name: 'plan',
						description: 'Plan it.',
						group: { whole, members: [leafRoute('draft', true)] },
					},
				],
			},
		},
	];

	test('marks a leaf not built, and a group none of whose leaves is', () => {
		const manifest = manifestAt(ROUTES, ['ship']);
		expect(manifest?.description).toBe('Ship it.');
		expect(manifest?.leaves).toEqual({
			now: 'Does now.',
			later: 'Does later. (not built)',
			plan: 'Plan it. (not built)',
		});
		expect(manifest?.groups?.plan?.description).toBe(
			'Plan it. (not built)',
		);
	});
});
