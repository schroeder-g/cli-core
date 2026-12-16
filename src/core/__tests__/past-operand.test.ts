import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { stripVTControlCharacters } from 'node:util';

import { object } from '@optique/core/constructs';
import { optional } from '@optique/core/modifiers';
import { argument, option } from '@optique/core/primitives';
import { choice, string } from '@optique/core/valueparser';

import { LOADED } from '../../routes/__tests__/kit.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import type { Action, Context, Operand } from '../command.ts';
import { commands } from '../program.ts';
import { config } from './fixture.ts';
import { routeOf } from './operands.ts';

/** Leaves past one and two operand groups, and the same with none. */
const LEAVES = [
	[
		['spec', 'alpha', 'status'],
		['dev', 'status'],
	],
	[
		['spec', 'alpha', 'task', 'T1', 'log'],
		['dev', 'work', 'log'],
	],
] as const;

const REFUSED_SPEC =
	'Error: `SPEC`: Expected one of "alpha" and "beta", but got "gamma".';

const REFUSED_TASK =
	'Error: `TASK`: Expected one of "T1" and "T2", but got "T9".';

interface PxContext extends Context {
	readonly spec?: Operand<string>;
	readonly task?: Operand<string>;
}

const { leaf, group, operandGroup, program } =
	commands(config).over<PxContext>();

/** What a leaf's run saw: its context's operands, and its own values. */
const seen = (own: object = {}): Action<PxContext> => ({
	readOnly: true,
	run: ctx => {
		ctx.out(JSON.stringify({ spec: ctx.spec, task: ctx.task, ...own }));
		return 0;
	},
});

const screenOf = (screen: string) => (ctx: PxContext) => {
	ctx.out(JSON.stringify({ screen, spec: ctx.spec, task: ctx.task }));
	return 0;
};

/**
 * `status`, `show --summary TEXT` and `find [ID]`, as each group holds
 * them.
 */
const leaves = () => [
	leaf({
		name: 'status',
		description: 'Its status.',
		plan: () => seen(),
	}),
	leaf({
		name: 'show',
		description: 'Show it.',
		args: object({
			summary: optional(
				option('--summary', string({ metavar: 'TEXT' })),
			),
		}),
		plan: ({ summary }) => seen({ summary }),
	}),
	leaf({
		name: 'find',
		description: 'Find one.',
		args: object({
			id: optional(argument(string({ metavar: 'ID' }))),
		}),
		plan: ({ id }) => seen({ id }),
	}),
];

/** `claim --owner OWNER` and `log`, as each nested group holds them. */
const nested = () => [
	leaf({
		name: 'claim',
		description: 'Claim it.',
		args: object({
			owner: optional(option('--owner', string({ metavar: 'OWNER' }))),
		}),
		plan: ({ owner }) => seen({ owner }),
	}),
	leaf({ name: 'log', description: 'Log on it.', plan: () => seen() }),
];

/**
 * `spec [SPEC]` over `task [TASK]`, each operand one of two words, and
 * `dev` over `work`, the same leaves under groups that read no operand.
 */
const MEMBERS = [
	operandGroup({
		name: 'spec',
		description: 'One spec.',
		operand: {
			metavar: 'SPEC',
			value: choice(['alpha', 'beta'], { metavar: 'SPEC' }),
			description: 'The spec.',
		},
		over: (ctx, spec) => ({ ...ctx, spec }),
		screen: screenOf('spec'),
		commands: [
			...leaves(),
			operandGroup({
				name: 'task',
				description: 'One task.',
				operand: {
					metavar: 'TASK',
					value: choice(['T1', 'T2'], { metavar: 'TASK' }),
					description: 'The task.',
				},
				over: (ctx, task) => ({ ...ctx, task }),
				screen: screenOf('task'),
				commands: nested(),
			}),
		],
	}),
	group({
		name: 'dev',
		description: 'No operand.',
		commands: [
			...leaves(),
			group({
				name: 'work',
				description: 'No operand.',
				commands: nested(),
			}),
		],
	}),
];

const session = () => ({
	context: (base: PxContext) => ({ ...base, root: tmpdir() }),
});

const eager = program({ name: 'px', commands: MEMBERS, session });

const routed = program({
	name: 'px',
	commands: MEMBERS.map(member => routeOf(member)),
	session,
});

/** One run of `defined`, and what its routes loaded. */
const runOf =
	(defined: typeof eager) =>
	async (argv: readonly string[], tty = false) => {
		LOADED.length = 0;
		const ran = await runCaptured(
			defined.run,
			argv,
			{ load: hermetic(config) },
			{ tty },
		);
		return { ...ran, loaded: [...LOADED] };
	};

const TREES = [
	['eagerly', runOf(eager)],
	['through routes', runOf(routed)],
] as const;

/** The usage a help page opens on. */
const usageOf = (page: string) => page.split('\n\n')[0];

/** The error line a refusal writes. */
const errorOf = (stderr: string) =>
	stderr.split('\n').find(line => line.startsWith('Error: '));

const asHelp = (words: readonly string[]) => ['help', ...words];

const asFlag = (words: readonly string[]) => [...words, '--help'];

describe.each(TREES)('help past an operand group, %s', (_, run) => {
	test.each(LEAVES)(
		'refuses a word %p takes no argument for, as Optique does for %p',
		async (leafWords, plainWords) => {
			const page = await run(asHelp(leafWords));
			for (const asked of [asHelp, asFlag]) {
				const plain = await run(asked([...plainWords, 'nosuch']));
				expect({
					code: plain.code,
					error: errorOf(plain.stderr),
				}).toEqual({
					code: 2,
					error: 'Error: Unexpected option or subcommand: `nosuch`.',
				});
				const across = await run(asked([...leafWords, 'nosuch']));
				expect({
					code: across.code,
					stdout: across.stdout,
					stderr: across.stderr,
				}).toEqual({
					code: 2,
					stdout: '',
					stderr: `${usageOf(page.stdout)}\n${errorOf(plain.stderr)}\n`,
				});
			}
		},
	);

	test('refuses an option a leaf past two operand groups does not take, and reads no word past a help flag, as Optique does', async () => {
		const plain = await run(['help', 'dev', 'work', 'claim', '--nope']);
		const across = await run([
			'help',
			'spec',
			'alpha',
			'task',
			'T1',
			'claim',
			'--nope',
		]);
		expect(plain.code).toBe(2);
		expect({
			code: across.code,
			error: errorOf(across.stderr),
		}).toEqual({
			code: 2,
			error: errorOf(plain.stderr),
		});
		const page = await run([
			'help',
			'spec',
			'alpha',
			'task',
			'T1',
			'claim',
		]);
		const past = await run([
			'spec',
			'alpha',
			'task',
			'T1',
			'claim',
			'--help',
			'nosuch',
		]);
		expect(
			(await run(['dev', 'work', 'claim', '--help', 'nosuch'])).code,
		).toBe(0);
		expect({ code: past.code, stdout: past.stdout }).toEqual({
			code: 0,
			stdout: page.stdout,
		});
	});

	test('reads the words a leaf takes as its positional as Optique reads them past no operand group, in either form', async () => {
		const page = await run(['help', 'spec', 'alpha', 'find']);
		for (const asked of [asHelp, asFlag]) {
			const across = await run(asked(['spec', 'alpha', 'find', 'one']));
			expect({ code: across.code, stdout: across.stdout }).toEqual({
				code: 0,
				stdout: page.stdout,
			});
		}

		const outcome = async (argv: readonly string[]) => {
			const { code, stderr } = await run(argv);
			return { code, error: errorOf(stderr) };
		};

		for (const [asked, code] of [
			[asHelp, 2],
			[asFlag, 0],
		] as const) {
			const past = await outcome(
				asked(['spec', 'alpha', 'find', 'one', 'two']),
			);
			expect(past.code).toBe(code);
			expect(past).toEqual(
				await outcome(asked(['dev', 'find', 'one', 'two'])),
			);
		}
	});
});

describe.each(TREES)(
	'a run that stops at an operand group, %s',
	(_, run) => {
		test.each([
			[['spec', 'gamma'], ['spec'], REFUSED_SPEC],
			[['spec', 'alpha', 'task', 'T9'], ['spec', 'task'], REFUSED_TASK],
			[['spec', 'gamma', 'task', 'T1'], ['spec', 'task'], REFUSED_SPEC],
			[['--dry-run', 'spec', 'gamma'], ['spec'], REFUSED_SPEC],
		] as const)(
			'refuses an operand %p its value refuses under the usage at %p, on a terminal and off one',
			async (argv, group, error) => {
				const page = await run(['help', ...group]);
				const expected = {
					code: 2,
					stdout: '',
					stderr: `${usageOf(page.stdout)}\n${error}\n`,
				};
				for (const tty of [false, true]) {
					const { code, stdout, stderr } = await run(argv, tty);
					expect({
						tty,
						code,
						stdout,
						stderr: stripVTControlCharacters(stderr),
					}).toEqual({ tty, ...expected });
				}
			},
		);

		test('prints the page of a group whose operands its values take, off a terminal', async () => {
			const page = await run(['help', 'spec', 'task']);
			expect(await run(['spec', 'alpha', 'task', 'T1'])).toMatchObject({
				code: 2,
				stdout: '',
				stderr: page.stdout,
			});
		});
	},
);

describe.each(TREES)(
	'a word refused past an operand group, %s',
	(_, run) => {
		test.each([
			[
				['help', 'spec', 'alpha', 'nosuch'],
				['help', 'dev', 'nosuch'],
			],
			[
				['spec', 'alpha', 'nosuch', '--help'],
				['dev', 'nosuch', '--help'],
			],
			[
				['help', 'spec', 'alpha', 'task', 'T1', 'nosuch'],
				['help', 'dev', 'work', 'nosuch'],
			],
			[
				['spec', 'alpha', 'task', 'T1', 'log', 'nosuch', '-h'],
				['dev', 'work', 'log', 'nosuch', '-h'],
			],
		] as const)(
			'is worded as Optique words it for help with no operand group: %p as %p',
			async (across, plain) => {
				for (const tty of [false, true]) {
					const words = await run(plain, tty);
					if (!tty)
						expect(errorOf(words.stderr)).toBe(
							'Error: Unexpected option or subcommand: `nosuch`.',
						);
					const { code, stderr } = await run(across, tty);
					expect({ tty, code, error: errorOf(stderr) }).toEqual({
						tty,
						code: 2,
						error: errorOf(words.stderr),
					});
				}
			},
		);

		test.each([
			[['spec', 'alpha', 'nosuch'], ['dev', 'nosuch'], 'nosuch'],
			[
				['spec', 'alpha', 'task', 'T1', 'nosuch'],
				['dev', 'work', 'nosuch'],
				'nosuch',
			],
			[
				['spec', 'alpha', 'status', 'nosuch'],
				['dev', 'status', 'nosuch'],
				'nosuch',
			],
			[['spec', 'log'], ['dev', 'log'], 'log'],
			[
				['--dry-run', 'spec', 'claim'],
				['--dry-run', 'dev', 'claim'],
				'claim',
			],
		] as const)(
			'is worded as Optique words it for a run with no operand group: %p as %p',
			async (across, plain, word) => {
				for (const tty of [false, true]) {
					const words = await run(plain, tty);
					if (!tty)
						expect(errorOf(words.stderr)).toBe(
							`Error: Unexpected option or argument: "${word}".`,
						);
					const { code, stderr } = await run(across, tty);
					expect({ tty, code, error: errorOf(stderr) }).toEqual({
						tty,
						code: 2,
						error: errorOf(words.stderr),
					});
				}
			},
		);
	},
);

describe('a help flag an option past an operand group takes as its value', () => {
	test.each([
		[
			['spec', 'alpha', 'show', '--summary', '-h'],
			{ spec: { word: 'alpha', value: 'alpha' }, summary: '-h' },
			['spec show', 'spec scope'],
		],
		[
			['spec', 'alpha', 'task', 'T1', 'claim', '--owner', '-h'],
			{
				spec: { word: 'alpha', value: 'alpha' },
				task: { word: 'T1', value: 'T1' },
				owner: '-h',
			},
			['spec task claim', 'spec scope', 'spec task scope'],
		],
	] as const)(
		'runs %p over each operand, as the eager tree does, its routes loading each scope',
		async (argv, seen, loaded) => {
			for (const [, run] of TREES) {
				const ran = await run(argv);
				expect({
					code: ran.code,
					stderr: ran.stderr,
					seen: JSON.parse(ran.stdout || 'null'),
				}).toEqual({ code: 0, stderr: '', seen });
			}
			expect((await runOf(routed)(argv)).loaded).toEqual([...loaded]);
		},
	);

	test('asks no scope where the flag asks for help', async () => {
		const run = runOf(routed);
		expect(
			await run(['spec', 'alpha', 'show', '--summary', 'x', '-h']),
		).toMatchObject({ code: 0, loaded: ['spec show'] });
		expect(
			await run(['spec', 'alpha', 'task', 'T1', 'claim', '-h']),
		).toMatchObject({ code: 0, loaded: ['spec task claim'] });
	});
});
