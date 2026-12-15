import { beforeEach, describe, expect, test } from 'bun:test';

import { string } from '@optique/core/valueparser';

import { hermetic, runCaptured } from '../../testing/index.ts';
import type { Context, Member } from '../command.ts';
import { describeProgram } from '../describe.ts';
import { commands } from '../program.ts';
import type { ProgramSpec } from '../program.ts';
import { config, nothing, session } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

type PrRecord = 'spec' | 'handoff' | 'board';

/** Each time the routed group loaded. */
const LOADS: string[] = [];

const LOG = 'pr spec <SPEC> task <TASK> log';
const LAND = 'pr spec <SPEC> task <TASK> land';
const CLAIM = 'pr spec <SPEC> task <TASK> claim';

const EVERY_LEAF = [
	`pr spec <SPEC> show               Show it.`,
	`${LOG}    Append a note.`,
	`${LAND}   Land it and write its handoff.`,
	`${CLAIM}  Claim it. (not built)`,
	`pr stack sync                     Sync the Stack.`,
	`pr init                           Set it up.`,
	`pr i                              Build a command interactively, at a group.`,
	`pr completion                     Generate shell completion script or provide completions.`,
];

const { leaf, group, operandGroup, notBuilt, program } = commands(
	config,
).over<Context, PrRecord>();

const stack = () =>
	group({
		name: 'stack',
		description: 'Work on the stack.',
		commands: [
			leaf({
				name: 'sync',
				description: 'Sync the Stack.',
				plan: nothing,
			}),
		],
	});

const TREE: Member<Context, PrRecord>[] = [
	operandGroup({
		name: 'spec',
		description: 'Read one spec.',
		operand: { metavar: 'SPEC', value: string({ metavar: 'SPEC' }) },
		commands: [
			leaf({
				name: 'show',
				description: 'Show it.',
				effects: { reads: ['spec'] },
				plan: nothing,
			}),
			operandGroup({
				name: 'task',
				description: 'Work on one task.',
				operand: {
					metavar: 'TASK',
					value: string({ metavar: 'TASK' }),
				},
				commands: [
					leaf({
						name: 'log',
						description: 'Append a note.',
						effects: {
							writes: [{ record: 'handoff', mode: 'appends' }],
						},
						plan: nothing,
					}),
					leaf({
						name: 'land',
						description: 'Land it and write its handoff.',
						effects: { writes: ['board'] },
						plan: nothing,
					}),
					leaf({
						name: 'claim',
						description: 'Claim it.',
						plan: notBuilt,
					}),
				],
				over: ctx => ctx,
			}),
		],
		over: ctx => ctx,
	}),
	{
		name: 'stack',
		description: 'Work on the stack.',
		group: {
			members: [{ name: 'sync', description: 'Sync the Stack.' }],
			whole: () => {
				LOADS.push('stack');
				return stack();
			},
		},
	},
	leaf({ name: 'init', description: 'Set it up.', plan: nothing }),
];

const defined = (
	more: Partial<
		Omit<ProgramSpec<Context, FixtureConfig>, 'commands'>
	> = {},
) => program({ name: 'pr', commands: TREE, session, ...more });

const pr = defined();

const opts = { load: hermetic(config) };

const run = (argv: readonly string[], of = pr) =>
	runCaptured(of.run, argv, opts);

const lines = (...found: string[]) => `${found.join('\n')}\n`;

beforeEach(() => {
	LOADS.length = 0;
});

describe('help <word>', () => {
	test('finds by word each leaf whose description or records hold it, a line each as its spelling then its description, with every route loaded', async () => {
		expect(await run(['help', 'handoff'])).toEqual({
			code: 0,
			stdout: lines(
				`${LOG}   Append a note.`,
				`${LAND}  Land it and write its handoff.`,
			),
			stderr: '',
		});
		expect(await run(['--dry-run', 'help', 'sync'])).toEqual({
			code: 0,
			stdout: lines('pr stack sync  Sync the Stack.'),
			stderr: '',
		});
		expect(LOADS).toEqual(['stack', 'stack']);
	});

	test('finds by word in a spelling past the name of the program, an operand as its metavar', async () => {
		const { stdout } = await run(['help', 'task>']);
		expect(stdout.split('\n')).toHaveLength(4);
		expect((await run(['help', 'pr spec'])).code).toBe(2);
	});

	test('finds by word only the leaves that hold every word, case aside', async () => {
		expect((await run(['help', 'handoff', 'land'])).stdout).toBe(
			lines(`${LAND}  Land it and write its handoff.`),
		);
		expect((await run(['help', 'HANDOFF', 'Land'])).stdout).toBe(
			lines(`${LAND}  Land it and write its handoff.`),
		);
		expect((await run(['help', 'the', 'STACK'])).stdout).toBe(
			lines('pr stack sync  Sync the Stack.'),
		);
	});

	test('finds by word a leaf that is not built, under its mark', async () => {
		expect((await run(['help', 'claim'])).stdout).toBe(
			lines(`${CLAIM}  Claim it. (not built)`),
		);
	});

	test('finds by word nothing: exit 2 with no command matches, the declared records and the way to every leaf', async () => {
		expect(await run(['help', 'zebra', 'land'])).toEqual({
			code: 2,
			stdout: '',
			stderr: lines(
				'error: no command matches zebra land',
				'  Records a command reads or writes: spec, handoff, board',
				'Try: pr help --all',
			),
		});
		const json = await run(
			['help', 'zebra', '--json'],
			defined({ globals: { json: true } }),
		);
		expect(json.code).toBe(2);
		expect(JSON.parse(json.stdout)).toEqual({
			error: 'no command matches zebra',
			detail: [
				'Records a command reads or writes: spec, handoff, board',
			],
			try: ['pr help --all'],
		});
		const bare = program({
			name: 'bare',
			commands: [
				leaf({ name: 'go', description: 'Go.', plan: nothing }),
			],
			session,
		});
		expect((await run(['help', 'zebra'], bare)).stderr).toBe(
			lines('error: no command matches zebra', 'Try: bare help --all'),
		);
	});

	test('finds by word no command a first word names: its help page prints, as it did', async () => {
		for (const [asked, flagged] of [
			[
				['help', 'spec'],
				['spec', '--help'],
			],
			[
				['help', 'init'],
				['init', '--help'],
			],
			[
				['help', 'i'],
				['i', '--help'],
			],
		] as const) {
			const page = await run(asked);
			expect(page).toEqual(await run(flagged));
			expect(page.stdout).toStartWith('Usage: pr ');
		}
		expect((await run(['help', 'completion'])).stdout).toContain(
			'Usage: pr completion',
		);
		const stray = await run(['help', 'spec', 'zebra', 'nope']);
		expect(stray.code).toBe(2);
		expect(stray.stderr).toContain('Usage: pr spec');
	});

	test('finds by word the same leaves under --json, in the shape help --json prints', async () => {
		const { code, stdout } = await run(['help', 'handoff', '--json']);
		const whole = await describeProgram(pr);
		expect(code).toBe(0);
		expect(stdout.trimEnd().split('\n')).toHaveLength(1);
		expect(JSON.parse(stdout)).toEqual({
			...whole,
			leaves: whole.leaves.filter(({ path }) =>
				['log', 'land'].includes(path.at(-1) ?? ''),
			),
		});
	});

	test('finds by word nothing an option beside the words is refused for', async () => {
		for (const argv of [
			['help', 'handoff', '--bogus'],
			['help', '--', 'handoff'],
			['handoff', '--help'],
		]) {
			const { code, stdout } = await run(argv);
			expect({ argv, code, stdout }).toEqual({
				argv,
				code: 2,
				stdout: '',
			});
		}
		expect(LOADS).toEqual([]);
	});
});

describe('help --all', () => {
	test('prints every leaf once, in the order of the tree, a line each', async () => {
		expect(await run(['help', '--all'])).toEqual({
			code: 0,
			stdout: lines(...EVERY_LEAF),
			stderr: '',
		});
		expect(await run(['--all', 'help'])).toEqual(
			await run(['help', '--all']),
		);
	});

	test('prints every leaf under the command path it is given', async () => {
		expect((await run(['help', 'spec', 'task', '--all'])).stdout).toBe(
			lines(
				`${LOG}    Append a note.`,
				`${LAND}   Land it and write its handoff.`,
				`${CLAIM}  Claim it. (not built)`,
			),
		);
		expect(LOADS).toEqual([]);
	});

	test('is no flag of a run that does not open on help, and narrows a search to nothing more', async () => {
		expect((await run(['--all'])).code).toBe(2);
		expect((await run(['init', '--all'])).code).toBe(2);
		expect((await run(['help', 'handoff', '--all'])).stdout).toBe(
			(await run(['help', 'handoff'])).stdout,
		);
	});
});

describe('--help --json', () => {
	test('answers as help --json does for the same words', async () => {
		for (const [flagged, asked] of [
			[
				['--help', '--json'],
				['help', '--json'],
			],
			[
				['spec', 'task', '-h', '--json'],
				['help', 'spec', 'task', '--json'],
			],
			[
				['init', '--json', '--help'],
				['help', 'init', '--json'],
			],
		] as const) {
			const answered = await run(flagged);
			expect(answered).toEqual(await run(asked));
			expect(answered.stdout).toStartWith('{"name":"pr"');
		}
	});
});
