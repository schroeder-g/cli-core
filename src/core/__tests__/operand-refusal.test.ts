import { describe, expect, test } from 'bun:test';
import {
	message,
	object,
	option,
	optional,
	string,
} from '../../args/index.ts';
import {
	hermetic,
	runCaptured,
	usageError,
} from '../../testing/index.ts';
import type { CapturedRunOptions } from '../../testing/index.ts';
import type { Awaitable, Context, Operand, Route } from '../command.ts';
import { Refusal } from '../errors.ts';
import { commands } from '../program.ts';
import type { ProgramSpec } from '../program.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

interface SpecContext extends Context {
	readonly spec: Operand<string>;
}

type Fill<C extends Context = Context> = (
	ctx: C,
) => Awaitable<string | undefined>;

interface Shape {
	readonly fill?: Fill;
	/** `TASK`'s fill, which makes `task` an operand group. */
	readonly task?: Fill<SpecContext>;
	/** Whether `task` is an operand group with no fill. */
	readonly nested?: boolean;
	readonly screen?: boolean;
	/** Whether `spec` runs `show` named alone. */
	readonly alone?: boolean;
}

const root = commands(config).over();

const specs = commands(config).over<SpecContext>();

const resolved: string[] = [];

const loaded: string[] = [];

const nothing = () => ({ steps: [] });

const TASK_VERBS = [
	specs.leaf({
		name: 'log',
		description: 'Log on it.',
		args: object({
			text: optional(option('--text', string({ metavar: 'TEXT' }))),
		}),
		plan: nothing,
	}),
	specs.leaf({
		name: 'claim',
		description: 'Claim it.',
		args: object({
			token: optional(option('--token', string({ metavar: 'TOKEN' }))),
		}),
		plan: nothing,
	}),
];

const AUDIT = root.group({
	name: 'audit',
	description: 'Read the audit trail.',
	commands: [
		root.leaf({ name: 'log', description: 'Its log.', plan: nothing }),
	],
});

const taskOf = ({ task, nested }: Shape) =>
	task === undefined && nested !== true
		? specs.group({
				name: 'task',
				description: 'Work on its tasks.',
				aliases: ['t'],
				commands: TASK_VERBS,
			})
		: specs.operandGroup({
				name: 'task',
				description: 'Work on one task.',
				aliases: ['t'],
				operand: {
					metavar: 'TASK',
					value: string({ metavar: 'TASK' }),
					fill: task,
				},
				over: ctx => ctx,
				commands: TASK_VERBS,
			});

const SCREEN = (ctx: SpecContext): number => {
	ctx.out(`screen ${ctx.spec.word ?? ''}`);
	return 0;
};

const specOf = (shape: Shape) =>
	root.operandGroup({
		name: 'spec',
		description: 'Read one spec.',
		operand: {
			metavar: 'SPEC',
			value: string({ metavar: 'SPEC' }),
			resolve: () => {
				resolved.push('SPEC');
				return Promise.resolve({ word: 'picked', completes: true });
			},
			fill: shape.fill,
		},
		over: (ctx, spec) => ({ ...ctx, spec }),
		screen: shape.screen === true ? SCREEN : undefined,
		alone: shape.alone === true ? 'show' : undefined,
		commands: [
			specs.leaf({
				name: 'show',
				description: 'Show it.',
				plan: () => ({
					readOnly: true,
					run: ctx => {
						ctx.out(`show ${ctx.spec.word ?? ''}`);
						return 0;
					},
				}),
			}),
			taskOf(shape),
		],
	});

const pr = (
	shape: Shape = {},
	spec: Partial<ProgramSpec<Context, FixtureConfig>> = {},
) =>
	root.program({
		name: 'pr',
		commands: [specOf(shape), AUDIT],
		session: () => ({ context: base => base }),
		...spec,
	});

const routedPr = (shape: Shape) => {
	const routes: Route[] = [
		{
			name: 'spec',
			description: 'Read one spec.',
			group: {
				operand: { metavar: 'SPEC' },
				whole: () => {
					loaded.push('spec');
					return specOf(shape);
				},
				members: [
					{ name: 'show', description: 'Show it.' },
					{
						name: 'task',
						description: 'Work on its tasks.',
						group: {
							whole: () => {
								throw new Error('task was loaded apart from spec');
							},
							members: [
								{ name: 'log', description: 'Log on it.' },
								{ name: 'claim', description: 'Claim it.' },
							],
						},
					},
				],
			},
		},
		{
			name: 'audit',
			description: 'Read the audit trail.',
			group: {
				whole: () => {
					loaded.push('audit');
					return AUDIT;
				},
				members: [{ name: 'log', description: 'Its log.' }],
			},
		},
	];
	return root.program({
		name: 'pr',
		commands: routes,
		session: () => ({ context: base => base }),
	});
};

const opts = { load: hermetic(config), env: { NO_COLOR: '1' } };

const run = (
	argv: readonly string[],
	defined = pr(),
	capturing?: CapturedRunOptions,
) => runCaptured(defined.run, argv, opts, capturing);

const UNPLACED = (word: string) =>
	`Unexpected option or subcommand: \`${word}\`.`;

const UNEXPECTED = (word: string) =>
	`Unexpected option or argument: "${word}".`;

describe('a verb from below an operand group', () => {
	test("is refused as a command in the operand's place, with the spelling that runs, off a terminal and on one in place of the group's screen", async () => {
		const refusal = {
			code: 2,
			stdout: '',
			stderr: (
				await usageError(pr().run, ['spec'], UNPLACED('log'), opts, [
					'Try: pr spec <SPEC> task log',
				])
			).stderr,
		};
		expect(await run(['spec', 'log'])).toEqual(refusal);
		const screened = pr({ screen: true });
		expect(await run(['spec', 'log'], screened)).toEqual(refusal);
		expect(await run(['spec', 'log'], screened, { tty: true })).toEqual(
			refusal,
		);
		expect(await run(['--dry-run', 'spec', 'log'], screened)).toEqual({
			...refusal,
			stderr: (
				await usageError(pr().run, ['spec'], UNPLACED('log'), opts, [
					'Try: pr --dry-run spec <SPEC> task log',
				])
			).stderr,
		});
		expect(await run(['spec', 'log', '--text', 'a b'])).toEqual({
			...refusal,
			stderr: (
				await usageError(pr().run, ['spec'], UNPLACED('log'), opts, [
					"Try: pr spec <SPEC> task log --text 'a b'",
				])
			).stderr,
		});
		expect(await run(['spec', 'log'], pr({ alone: true }))).toEqual(
			refusal,
		);
		expect(await run(['spec', 'claim', 'zzz'])).toEqual({
			...refusal,
			stderr: (
				await usageError(pr().run, ['spec'], UNPLACED('claim'), opts, [
					'Try: pr spec <SPEC> task claim zzz',
				])
			).stderr,
		});
	});

	test("stays the operand, not a command in the operand's place, behind a --, before one of the group's verbs, or where it names no leaf below", async () => {
		const screened = pr({ screen: true });
		expect(
			await run(['spec', '--', 'log'], screened, { tty: true }),
		).toEqual({ code: 0, stdout: 'screen log\n', stderr: '' });
		const piped = await run(['spec', '--', 'log'], screened);
		expect(piped.code).toBe(2);
		expect(piped.stderr).toStartWith('Usage: pr spec ');
		expect(piped.stderr).not.toContain(UNPLACED('log'));
		expect(piped.stderr).not.toContain('Try: ');
		expect(await run(['spec', 'log', 'show'])).toEqual({
			code: 0,
			stdout: 'show log\n',
			stderr: '',
		});
		expect(await run(['spec', 'zzz'], screened, { tty: true })).toEqual(
			{ code: 0, stdout: 'screen zzz\n', stderr: '' },
		);
		expect(
			await run(['spec', 'audit'], screened, { tty: true }),
		).toEqual({ code: 0, stdout: 'screen audit\n', stderr: '' });
	});

	test("answers a command in the operand's place as try under --json, where the program declares it", async () => {
		const { code, stdout } = await run(
			['--json', 'spec', 'log'],
			pr({}, { globals: { json: true } }),
		);
		expect(code).toBe(2);
		expect(JSON.parse(stdout)).toEqual({
			error: UNPLACED('log'),
			try: ['pr --json spec <SPEC> task log'],
		});
	});
});

describe('a spelling through an operand group', () => {
	const refused = async (
		argv: readonly string[],
		shape: Shape,
		capturing?: CapturedRunOptions,
	) => {
		const { code, stderr } = await run(argv, pr(shape), capturing);
		expect({ argv, code }).toEqual({ argv, code: 2 });
		return stderr
			.split('\n')
			.filter(line => line.startsWith('Try: '))
			.map(line => line.slice('Try: '.length));
	};

	test('carries an operand filled by what its fill answers, for a refused word, a verb in its place and an operand moved before its verb, piped or on a terminal', async () => {
		resolved.length = 0;
		const alpha = { fill: () => 'alpha', screen: true };
		expect(await refused(['spec', 'log'], alpha)).toEqual([
			'pr spec alpha task log',
		]);
		expect(
			await refused(['spec', 'log'], alpha, { tty: true }),
		).toEqual(['pr spec alpha task log']);
		expect(await refused(['claim', 'T02'], alpha)).toEqual([
			'pr spec alpha task claim T02',
		]);
		expect(
			await refused(['spec', 'task', 'claim', 'T02'], {
				fill: () => Promise.resolve('a b'),
				task: () => 'T01',
			}),
		).toEqual(["pr spec 'a b' task T02 claim"]);
		expect(
			await refused(['spec', 'log'], {
				fill: () => 'alpha',
				task: ctx => `T-${ctx.spec.word ?? 'none'}`,
			}),
		).toEqual(['pr spec alpha task T-alpha log']);
		expect(resolved).toEqual([]);
	});

	test('keeps the word a run typed over an operand filled, which scopes the fill of an operand below it', async () => {
		const alpha = { fill: () => 'alpha' };
		expect(await refused(['spec', 'x', 'task', 'lgo'], alpha)).toEqual([
			'pr spec x task log',
		]);
		expect(await refused(['spec', 'x', 'claim'], alpha)).toEqual([
			'pr spec x task claim',
		]);
		expect(
			await refused(['spec', '--', 'show', 'claim'], alpha),
		).toEqual(['pr spec -- show task claim']);
		const tasks = {
			...alpha,
			task: (ctx: SpecContext) => `T-${ctx.spec.word ?? 'none'}`,
		};
		expect(await refused(['spec', 'x', 'claim'], tasks)).toEqual([
			'pr spec x task T-x claim',
		]);
		expect(
			await refused(['spec', 'x', 'task', 'T01', 'lgo'], tasks),
		).toEqual(['pr spec x task T01 log']);
	});

	test('quotes an operand filled by a word a run would read as a verb or an option, and spells one no run can read as its metavar', async () => {
		for (const [fill, spelt] of [
			['show', '-- show'],
			['t', '-- t'],
			['--help', '-- --help'],
			['-x', '-- -x'],
			['', '<SPEC>'],
			['--', '<SPEC>'],
		] as const)
			expect(
				await refused(['spec', 'log'], { fill: () => fill }),
			).toEqual([`pr spec ${spelt} task log`]);
		expect(
			await refused(['spec', 'task', 'claim', 'T02'], {
				fill: () => 'show',
				nested: true,
			}),
		).toEqual(['pr spec -- show task T02 claim']);
	});

	test('hands an operand filled a context that asks nothing', async () => {
		expect(
			await refused(
				['spec', 'log'],
				{ fill: ctx => ctx.prompt('Which spec? ') },
				{ tty: true },
			),
		).toEqual(['pr spec <SPEC> task log']);
	});

	test('spells an operand filled by nothing, by a refusal or over a context that refuses as its metavar, and throws any other error on', async () => {
		const calls: string[] = [];
		for (const fill of [
			undefined,
			() => undefined,
			() => {
				throw new Refusal('no branch names a spec');
			},
			() => Promise.reject(new Refusal('no spec is checked out')),
		])
			expect(await refused(['spec', 'log'], { fill })).toEqual([
				'pr spec <SPEC> task log',
			]);
		const rootless = pr(
			{
				fill: () => {
					calls.push('fill');
					return 'alpha';
				},
			},
			{
				root: () => {
					throw new Refusal('not in a checkout');
				},
			},
		);
		expect((await run(['spec', 'log'], rootless)).stderr).toEqual(
			(
				await usageError(pr().run, ['spec'], UNPLACED('log'), opts, [
					'Try: pr spec <SPEC> task log',
				])
			).stderr,
		);
		expect(calls).toEqual([]);
		const broken = await run(
			['spec', 'log'],
			pr({
				fill: () => {
					throw new Error('the branch reader broke');
				},
			}),
		);
		expect(broken.code).toBe(1);
		expect(broken.stderr).toContain('the branch reader broke');
		expect(broken.stderr).not.toContain('Try: ');
		expect(
			(
				await run(
					['claim'],
					pr({
						fill: () => {
							throw new Error('the branch reader broke');
						},
					}),
				)
			).code,
		).toBe(1);
	});

	test("carries an operand filled from a route's group, loaded whole for it, and loads nothing else", async () => {
		const defined = routedPr({ fill: () => 'alpha' });
		loaded.length = 0;
		expect((await run(['log'], defined)).stderr).toEqual(
			(
				await usageError(pr().run, [], UNEXPECTED('log'), opts, [
					'Try: pr spec alpha task log',
					'Try: pr audit log',
				])
			).stderr,
		);
		expect(loaded).toEqual(['spec']);
		loaded.length = 0;
		expect((await run(['spec', 'log'], defined)).stderr).toEqual(
			(
				await usageError(pr().run, ['spec'], UNPLACED('log'), opts, [
					'Try: pr spec alpha task log',
				])
			).stderr,
		);
		expect(loaded).toEqual(['spec']);
		loaded.length = 0;
		expect((await run(['audit', 'lgo'], defined)).stderr).toEqual(
			(
				await usageError(pr().run, ['audit'], UNEXPECTED('lgo'), opts, [
					'Try: pr audit log',
				])
			).stderr,
		);
		expect(loaded).toEqual([]);
	});
});

describe('an operand group left without its operand', () => {
	test('refuses an operand after its verb with the spelling that moves it before the verb, the words after it carried', async () => {
		expect(await run(['spec', 'show', 'x'])).toEqual({
			code: 2,
			stdout: '',
			stderr: (
				await usageError(
					pr().run,
					['spec', 'x', 'show'],
					'SPEC goes before the command.',
					opts,
					['Try: pr spec x show'],
				)
			).stderr,
		});
		expect(
			await run(['spec', 'task', 'log', 'x', '--text', 'a b']),
		).toEqual({
			code: 2,
			stdout: '',
			stderr: (
				await usageError(
					pr().run,
					['spec', 'x', 'task', 'log'],
					'SPEC goes before the command.',
					opts,
					["Try: pr spec x task log --text 'a b'"],
				)
			).stderr,
		});
	});

	test("names the innermost site left out for an operand after its verb under nested groups, an outer one's word kept", async () => {
		const nested = pr({ nested: true });
		expect(
			await run(['spec', 'x', 'task', 'claim', 'T02'], nested),
		).toEqual({
			code: 2,
			stdout: '',
			stderr: (
				await usageError(
					pr({ nested: true }).run,
					['spec', 'x', 'task', 'y', 'claim'],
					'TASK goes before the command.',
					opts,
					['Try: pr spec x task T02 claim'],
				)
			).stderr,
		});
		expect(await run(['spec', 'task', 'claim', 'T02'], nested)).toEqual(
			{
				code: 2,
				stdout: '',
				stderr: (
					await usageError(
						pr({ nested: true }).run,
						['spec', 'x', 'task', 'y', 'claim'],
						'TASK goes before the command.',
						opts,
						['Try: pr spec <SPEC> task T02 claim'],
					)
				).stderr,
			},
		);
	});

	test('quotes an operand after its verb that names a verb of its group by an alias, and shows no secret value past a -- that quotes an operand', async () => {
		expect((await run(['spec', 'show', 't'])).stderr).toEqual(
			(
				await usageError(
					pr().run,
					['spec', 'x', 'show'],
					'SPEC goes before the command.',
					opts,
					['Try: pr spec -- t show'],
				)
			).stderr,
		);
		expect(
			(
				await run(
					[
						'spec',
						'--',
						'x',
						'task',
						'claim',
						'--token',
						'hunter2',
						'T02',
					],
					pr({ nested: true }),
				)
			).stderr,
		).toEqual(
			(
				await usageError(
					pr({ nested: true }).run,
					['spec', 'x', 'task', 'y', 'claim'],
					'TASK goes before the command.',
					opts,
					['Try: pr spec -- x task T02 claim --token <TOKEN>'],
				)
			).stderr,
		);
	});

	test("keeps Optique's error, not an operand after its verb, for a stray word where the operand was typed", async () => {
		expect(await run(['spec', 'x', 'show', 'y'])).toEqual({
			code: 2,
			stdout: '',
			stderr: (
				await usageError(
					pr().run,
					['spec', 'x', 'show'],
					UNEXPECTED('y'),
					opts,
				)
			).stderr,
		});
		expect(
			await run(
				['spec', 'x', 'task', 'T01', 'claim', 'T02'],
				pr({ nested: true }),
			),
		).toEqual({
			code: 2,
			stdout: '',
			stderr: (
				await usageError(
					pr({ nested: true }).run,
					['spec', 'x', 'task', 'y', 'claim'],
					UNEXPECTED('T02'),
					opts,
				)
			).stderr,
		});
	});
});

describe('an operand', () => {
	test('described by a message, by code that is not type-checked, reads as the same text given as a string', async () => {
		const described = (description: unknown) =>
			root.program({
				name: 'pr',
				commands: [
					root.operandGroup({
						name: 'spec',
						description: 'Read one spec.',
						operand: {
							metavar: 'SPEC',
							value: string({ metavar: 'SPEC' }),
							description: description as string,
						},
						over: ctx => ctx,
						commands: [
							root.leaf({
								name: 'show',
								description: 'Show it.',
								plan: nothing,
							}),
						],
					}),
					AUDIT,
				],
				session: () => ({ context: base => base }),
			});

		const worded = described('The spec, by its name.');
		const messaged = described(message`The spec, by its name.`);
		for (const argv of [
			['help', '--json'],
			['help', 'show'],
			['help', '--all'],
			['spec', '--help'],
			['spec', 'x', 'show', '--help'],
			['show'],
			['spec', 'show', 'x'],
		]) {
			const ran = await run(argv, worded);
			expect(ran.code).not.toBe(1);
			expect({ argv, ...(await run(argv, messaged)) }).toEqual({
				argv,
				...ran,
			});
		}
		expect(
			JSON.parse((await run(['help', '--json'], messaged)).stdout)
				.leaves[0].fields[0],
		).toMatchObject({
			kind: 'operand',
			metavar: 'SPEC',
			description: 'The spec, by its name.',
		});
	});
});
