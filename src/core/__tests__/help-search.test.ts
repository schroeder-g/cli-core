import { beforeEach, describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { withDefault } from '@optique/core/modifiers';
import { option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import type { Context, Member } from '../command.ts';
import { describeProgram } from '../help/describe.ts';
import { findCommandLine } from '../help/page.ts';
import type { ProgramSpec } from '../program.ts';
import { programs } from './programs.ts';
import { config, LOADS, nothing, session } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';
import { runOf } from './operands.ts';

type PrRecord = 'spec' | 'handoff' | 'board';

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

const { leaf, group, operandGroup, notBuilt, program } = programs(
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
						effects: {
							writes: [{ record: 'board', mode: 'replaces' }],
						},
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

const run = (argv: readonly string[], of = pr) => runOf(of)(argv);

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
		expect((await run(['help', 'task>'])).stdout).toBe(
			lines(
				`${LOG}    Append a note.`,
				`${LAND}   Land it and write its handoff.`,
				`${CLAIM}  Claim it. (not built)`,
			),
		);
		expect((await run(['help', 'pr spec'])).code).toBe(2);
	});

	test('finds by word nothing for an empty word', async () => {
		expect(await run(['help', ''])).toMatchObject({
			code: 2,
			stdout: '',
		});
	});

	test('finds by word and lists without running a default, and names without its error a command that does not load', async () => {
		const DEFAULTED: string[] = [];
		const SECRET = 'https://ops:hunter2@vault.internal';
		const UNLOADED = 'pr: vault does not load\n';
		const guarded = program({
			name: 'pr',
			commands: [
				leaf({
					name: 'fetch',
					description: 'Fetch it.',
					args: object({
						remote: withDefault(
							option('--remote', string({ metavar: 'REMOTE' })),
							() => {
								DEFAULTED.push('remote');
								return 'origin';
							},
						),
					}),
					plan: nothing,
				}),
				{
					name: 'vault',
					description: 'Read the vault.',
					load: () => {
						throw new Error(`connect to ${SECRET} failed`);
					},
				},
			],
			session,
		});
		expect(await run(['help', 'it.'], guarded)).toEqual({
			code: 0,
			stdout: lines('pr fetch  Fetch it.'),
			stderr: UNLOADED,
		});
		expect(await run(['help', '--all'], guarded)).toEqual({
			code: 0,
			stdout: lines(
				'pr fetch       Fetch it.',
				'pr vault       Read the vault.',
				'pr completion  Generate shell completion script or provide completions.',
			),
			stderr: UNLOADED,
		});
		const none = await run(['help', 'zebra'], guarded);
		expect(none.code).toBe(2);
		expect(none.stderr).toStartWith(UNLOADED);
		expect(none.stderr).not.toContain(SECRET);
		expect(DEFAULTED).toEqual([]);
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

	test('finds by word nothing: exit 2 with no command matches, the declared records and the way to list them all', async () => {
		expect(await run(['help', 'zebra', 'land'])).toEqual({
			code: 2,
			stdout: '',
			stderr: lines(
				'error: no command matches zebra land',
				'  Records a command reads or writes: spec, handoff, board',
				'Try: pr help --all',
			),
		});
		for (const of of [pr, defined({ globals: { json: true } })])
			expect(await run(['help', 'zebra', '--json'], of)).toEqual({
				code: 2,
				stdout: lines(
					'{"error":"no command matches zebra","detail":["Records a command reads or writes: spec, handoff, board"],"try":["pr help --all"]}',
				),
				stderr: lines(
					'error: no command matches zebra',
					'  Records a command reads or writes: spec, handoff, board',
					'Try: pr help --all',
				),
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
		expect((await run(['help', 'zebra', '--json'], bare)).stdout).toBe(
			lines(
				'{"error":"no command matches zebra","try":["bare help --all"]}',
			),
		);
	});

	test('names a near command under help ahead of the way to list them all, as the bare run spells it, on stderr and as data', async () => {
		const records =
			'  Records a command reads or writes: spec, handoff, board';
		for (const [words, spelt] of [
			[['stak', 'sync'], 'pr stack sync'],
			[['initt'], 'pr init'],
		] as const) {
			const bare = await run(words);
			expect(bare.stderr).toEndWith(lines(`Try: ${spelt}`));
			expect(await run(['help', ...words])).toEqual({
				code: 2,
				stdout: '',
				stderr: lines(
					`error: no command matches ${words.join(' ')}`,
					records,
					`Try: ${spelt}`,
					'Try: pr help --all',
				),
			});
			expect(
				JSON.parse((await run(['help', ...words, '--json'])).stdout),
			).toEqual({
				error: `no command matches ${words.join(' ')}`,
				detail: [records.trim()],
				try: [spelt, 'pr help --all'],
			});
		}
		expect((await run(['help', 'lnad'])).stderr).toBe(
			lines(
				'error: no command matches lnad',
				records,
				'Try: pr help --all',
			),
		);
	});

	test('prints no word typed where an operand or a positional goes beside a near command under help, on stderr or as data', async () => {
		const TYPED = 'PLACEHOLDER-VALUE';
		const vault = program({
			name: 'pr',
			brief: 'Work on pull requests.',
			commands: [
				...TREE,
				operandGroup({
					name: 'vault',
					description: 'Read the vault.',
					operand: {
						metavar: 'TOKEN',
						value: string({ metavar: 'TOKEN' }),
					},
					commands: [
						leaf({
							name: 'open',
							description: 'Open it.',
							plan: nothing,
						}),
					],
					over: ctx => ctx,
				}),
			],
			session,
		});
		for (const [words, spelt] of [
			[['valt', TYPED, 'open'], ['pr vault <TOKEN> open']],
			[['valt', TYPED, 'opne'], ['pr vault']],
			[['valt', TYPED], ['pr vault']],
			[['spek', TYPED, 'show'], ['pr spec <SPEC> show']],
			[['spek', TYPED, 'task', TYPED, 'claim'], [CLAIM]],
			[['initt', TYPED], ['pr init']],
		] as const) {
			const { stderr } = await runOf(vault)(['help', ...words]);
			expect(
				stderr.split('\n').filter(line => line.startsWith('Try: ')),
			).toEqual(
				[...spelt, 'pr help --all'].map(line => `Try: ${line}`),
			);
			const { stdout } = await runOf(vault)([
				'help',
				...words,
				'--json',
			]);
			expect(JSON.parse(stdout).try).toEqual([
				...spelt,
				'pr help --all',
			]);
			expect(JSON.stringify(JSON.parse(stdout).try)).not.toContain(
				TYPED,
			);
		}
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
			groups: whole.groups?.filter(({ path }) => path[0] !== 'stack'),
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

	test('prints every leaf only after the word help, and narrows no search', async () => {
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
			[
				['spec', '--', 'show', 'show', '--help', '--json'],
				['help', 'spec', 'show', '--json'],
			],
			[
				['spec', '--', '--json', 'task', '-h', '--json'],
				['help', 'spec', 'task', '--json'],
			],
		] as const) {
			const answered = await run(flagged);
			expect(answered).toEqual(await run(asked));
			expect(answered.stdout).toStartWith('{"version":1,"name":"pr"');
		}
	});

	test('prints the page where a -- ends the options ahead of either flag', async () => {
		for (const argv of [
			['init', '--help', '--', '--json'],
			['spec', '--', 'x', 'show', '--', '--help', '--json'],
		])
			expect((await run(argv)).stdout).not.toStartWith('{');
	});
});

describe('the line that points to the search', () => {
	const FIND = 'Find a command: pr help <word>';
	const EVERY =
		'Every command: pr help --all, or as JSON: pr help --json';

	test('points to the search at the end of the root page and of a group page, ahead of the exit table', async () => {
		for (const argv of [
			['help'],
			['--help'],
			['help', '-v'],
			['help', 'help'],
			[],
		]) {
			const ran = await run(argv);
			expect(ran.stdout + ran.stderr).toMatch(
				new RegExp(
					String.raw`\n\n${EVERY}\n\n${FIND}\n\nExit codes: [^\n]+\.\n$`,
				),
			);
		}
		for (const argv of [
			['help', 'spec'],
			['spec', 'task', '--help'],
			['stack', '--help'],
			['stack'],
		]) {
			const ran = await run(argv);
			const page = ran.stdout + ran.stderr;
			expect(page).toMatch(
				new RegExp(String.raw`\n\n${FIND}\n\nExit codes: [^\n]+\.\n$`),
			);
			expect(page).not.toContain('Every command:');
		}
	});

	test('is findCommandLine\u2019s for the program\u2019s name, as written on a page and after a refusal, for a program that writes it itself', async () => {
		expect(findCommandLine('pr')).toBe(FIND);
		expect((await run(['help'])).stdout).toContain(
			`\n\n${findCommandLine('pr')}\n\n`,
		);
		expect((await run(['nope'])).stderr).toEndWith(
			`\n${findCommandLine('pr')}\n`,
		);
	});

	test('points to the search on no page of a leaf', async () => {
		for (const argv of [
			['help', 'init'],
			['spec', 'show', '--help'],
			['help', 'i'],
		])
			expect((await run(argv)).stdout).not.toContain('Find a command');
	});

	test('points to the search after the error of a refused word that is near no command', async () => {
		expect((await run(['zebra'])).stderr).toMatch(
			new RegExp(
				String.raw`^Usage: pr [^\n]*\nError: [^\n]*zebra[^\n]*\n${FIND}\n$`,
			),
		);
		expect((await run(['stack', 'zebra'])).stderr).toEndWith(
			`"zebra".\n${FIND}\n`,
		);
	});

	test('points to the search after no refusal that spells a command, names a flag of a leaf or is a leaf of its own', async () => {
		for (const argv of [
			['inti'],
			['sync'],
			['init', '--bogus'],
			['init', 'zebra'],
			['stack', '--bogus'],
			['help', 'spec', 'zebra', 'nope'],
		]) {
			const { code, stderr } = await run(argv);
			expect({ argv, code }).toEqual({ argv, code: 2 });
			expect(stderr).not.toContain('Find a command');
		}
	});

	test('points to the search nowhere under search: false, and help <word> still finds', async () => {
		const quiet = defined({ search: false });
		for (const argv of [
			['help'],
			['help', 'spec'],
			['stack'],
			['zebra'],
			['stack', 'zebra'],
		]) {
			const { stdout, stderr } = await run(argv, quiet);
			expect(stdout + stderr).not.toContain('Find a command');
			expect(stdout + stderr).not.toContain('Every command');
		}
		expect((await run(['help', 'claim'], quiet)).stdout).toBe(
			lines(`${CLAIM}  Claim it. (not built)`),
		);
		expect((await run(['help', '--all'], quiet)).stdout).toBe(
			lines(...EVERY_LEAF),
		);
	});
});
