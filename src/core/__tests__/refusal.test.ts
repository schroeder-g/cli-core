import { describe, expect, test } from 'bun:test';

import {
	argument,
	flag,
	object,
	option,
	optional,
	string,
} from '../../args/index.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import { Refusal, UsageError } from '../errors.ts';
import { commands } from '../program.ts';
import type { ProgramSpec } from '../program.ts';
import type { Context } from '../command.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

const SPELLINGS = ['pr env get KEY', 'pr logs'];

const { leaf, group, operandGroup, program } = commands(config).over();

const refusing = (refusal: Refusal) => () => {
	throw refusal;
};

const commandsOf = [
	leaf({
		name: 'deny',
		description: 'Refuse with a reason and its detail.',
		plan: refusing(
			new Refusal('the gate is shut', {
				detail: ['the key is lost', 'the guard\u001b[31m is out'],
				code: 3,
			}),
		),
	}),
	leaf({
		name: 'shrug',
		description: 'Refuse plainly.',
		plan: refusing(new Refusal('nothing to do')),
	}),
];

const refuser = (
	spec: Partial<ProgramSpec<Context, FixtureConfig>> = {},
) =>
	program({
		name: 'rf',
		globals: { json: true },
		commands: commandsOf,
		session: () => ({ context: base => base }),
		...spec,
	});

const run = (argv: readonly string[], defined = refuser()) =>
	runCaptured(defined.run, argv, { load: hermetic(config) });

describe('a refusal', () => {
	test('prints its reason, then its detail indented, and exits with its code', async () => {
		expect(await run(['deny'])).toEqual({
			code: 3,
			stdout: '',
			stderr:
				'error: the gate is shut\n  the key is lost\n  the guard\\x1b[31m is out\n',
		});
		expect(await run(['shrug'])).toEqual({
			code: 2,
			stdout: '',
			stderr: 'error: nothing to do\n',
		});
	});

	test('under --json, also answers one JSON document on stdout', async () => {
		const denied = await run(['--json', 'deny']);
		expect(denied.code).toBe(3);
		expect(denied.stderr).toBe((await run(['deny'])).stderr);
		expect(JSON.parse(denied.stdout)).toEqual({
			error: 'the gate is shut',
			detail: ['the key is lost', 'the guard\u001b[31m is out'],
		});
		expect(denied.stdout.trimEnd().split('\n')).toHaveLength(1);
		const shrugged = await run(['shrug', '--json']);
		expect(JSON.parse(shrugged.stdout)).toEqual({
			error: 'nothing to do',
		});
	});

	test('under --json, a parse error answers its text as JSON, stderr as without', async () => {
		for (const argv of [['nope'], ['deny', '--nope']]) {
			const plain = await run(argv);
			const json = await run(['--json', ...argv]);
			expect(json.code).toBe(2);
			expect(json.stderr).toBe(plain.stderr);
			expect(JSON.parse(json.stdout)).toEqual({
				error: expect.stringMatching(
					/^Unexpected option or argument: /,
				),
			});
		}
		expect((await run(['nope'])).stdout).toBe('');
	});

	test("is restyled on stderr by the program's renderer, its JSON cli-core's", async () => {
		const styled = refuser({
			refusal: ({ message, detail, code }, write) => {
				write(`refused (${code}): ${message}`);
				for (const line of detail) write(`  - ${line}`);
			},
		});
		const denied = await run(['--json', 'deny'], styled);
		expect(denied.code).toBe(3);
		expect(denied.stderr).toBe(
			'refused (3): the gate is shut\n  - the key is lost\n  - the guard\u001b[31m is out\n',
		);
		expect(JSON.parse(denied.stdout)).toEqual({
			error: 'the gate is shut',
			detail: ['the key is lost', 'the guard\u001b[31m is out'],
		});
	});

	test('answers no JSON where the program declares no --json', async () => {
		const plain = refuser({ globals: {} });
		expect((await run(['deny'], plain)).stdout).toBe('');
		expect((await run(['--json', 'deny'], plain)).stdout).toBe('');
	});
});

const nothing = () => ({ steps: [] });

const secret = optional(flag('--secret'));

const DUMP = {
	name: 'dump',
	description: 'Read every variable.',
	plan: (asked: { readonly secret: true | undefined }) => {
		if (asked.secret === true)
			throw new Refusal('secrets stay put', {
				try: SPELLINGS,
				code: 3,
			});
		return nothing();
	},
};

/**
 * `pr` and its commands: `spec [SPEC]` over `show` and `task (log |
 * land)`, `audit log`, `env (get | dump | deny)` and `logs`; `dump`
 * takes a `--json` of its own where the program declares none.
 */
const spelling = (
	spec: Partial<ProgramSpec<Context, FixtureConfig>> = {},
) => {
	const declared = spec.globals?.json === true;
	return program({
		name: 'pr',
		commands: [
			operandGroup({
				name: 'spec',
				description: 'Read one spec.',
				operand: {
					metavar: 'SPEC',
					value: string({ metavar: 'SPEC' }),
				},
				over: ctx => ctx,
				commands: [
					leaf({
						name: 'show',
						description: 'Show it.',
						plan: nothing,
					}),
					group({
						name: 'task',
						description: 'Work on its tasks.',
						commands: [
							leaf({
								name: 'log',
								description: 'Log on it.',
								args: object({
									text: optional(
										option('--text', string({ metavar: 'TEXT' })),
									),
								}),
								plan: nothing,
							}),
							leaf({
								name: 'land',
								description: 'Land it.',
								plan: nothing,
							}),
						],
					}),
				],
			}),
			group({
				name: 'audit',
				description: 'Read the audit trail.',
				commands: [
					leaf({ name: 'log', description: 'Its log.', plan: nothing }),
					leaf({
						name: 'trail',
						description: 'Its trail.',
						plan: nothing,
					}),
				],
			}),
			group({
				name: 'env',
				description: 'Read the environment.',
				commands: [
					leaf({
						name: 'get',
						description: 'Read one variable.',
						args: object({ key: argument(string({ metavar: 'KEY' })) }),
						plan: ({ key }) => {
							if (key === 'HOME')
								throw new UsageError('HOME is not read here', {
									detail: ["it is the shell's"],
								});
							return nothing();
						},
					}),
					declared
						? leaf({ ...DUMP, args: object({ secret }) })
						: leaf({
								...DUMP,
								args: object({
									json: optional(flag('--json')),
									secret,
								}),
							}),
				],
			}),
			leaf({
				name: 'logs',
				description: 'Read the logs.',
				plan: nothing,
			}),
		],
		session: () => ({ context: base => base }),
		...spec,
	});
};

const plain = spelling();

const withJson = spelling({ globals: { json: true } });

const UNEXPECTED = (word: string) =>
	`Unexpected option or argument: "${word}".`;

/**
 * What a refused parse prints: one usage line, the error, each
 * spelling.
 */
const refusedWith = (
	usage: string,
	word: string,
	spellings: readonly string[] = [],
) =>
	expect.stringMatching(
		new RegExp(
			`^Usage: ${usage}[^\\n]*\\n${[
				`Error: ${UNEXPECTED(word)}`,
				...spellings.map(spelt => `Try: ${spelt}`),
			]
				.map(line => line.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'))
				.join('\\n')}\\n$`,
		),
	);

describe('a refused word', () => {
	test('names the full spelling of every leaf of that name, from the program through each group and operand, the words after it carried', async () => {
		expect(await run(['spec', 'x', 'land'], plain)).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr spec ', 'land', [
				'pr spec <SPEC> task land',
			]),
		});
		expect(
			await run(['spec', 'x', 'log', '--text', 'it is done'], plain),
		).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr spec ', 'log', [
				"pr spec <SPEC> task log --text 'it is done'",
				"pr audit log --text 'it is done'",
			]),
		});
		expect(await run(['trail'], plain)).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr ', 'trail', ['pr audit trail']),
		});
	});

	test('a transposed word, or one an edit or two from a command of its group, is spelled as that command; a word near none gets no spelling', async () => {
		expect(await run(['audit', 'lgo'], plain)).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr audit ', 'lgo', ['pr audit log']),
		});
		expect(await run(['spec', 'x', 'task', 'lnad'], plain)).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr spec \\[SPEC\\] task ', 'lnad', [
				'pr spec <SPEC> task land',
			]),
		});
		expect(await run(['evn', 'get', 'HOME'], plain)).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr ', 'evn', ['pr env get HOME']),
		});
		for (const argv of [
			['audit', 'x'],
			['audit', 'foo'],
			['env', 'zzz'],
		])
			expect({ argv, ...(await run(argv, plain)) }).toEqual({
				argv,
				code: 2,
				stdout: '',
				stderr: refusedWith(`pr ${argv[0]} `, argv[1] ?? ''),
			});
	});
});

describe('a refused flag', () => {
	test("is spelled from the leaf's own flags and the globals alone, never as itself, and not at all when none is near", async () => {
		expect(
			await run(['spec', 'x', 'task', 'log', '--txt', 'done'], plain),
		).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr spec \\[SPEC\\] task log ', '--txt', [
				'pr spec x task log --text done',
			]),
		});
		expect(await run(['--dry-rn', 'logs'], plain)).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr logs ', '--dry-rn', [
				'pr --dry-run logs',
			]),
		});
		expect(await run(['--confg=a.toml'], plain)).toEqual({
			code: 2,
			stdout: '',
			stderr: refusedWith('pr ', '--confg=a.toml', [
				'pr --config=a.toml',
			]),
		});
		// `--text` is log's and `--secret` dump's: neither is get's.
		for (const [argv, usage, word] of [
			[['env', 'get', 'k', '--txt'], 'pr env get ', '--txt'],
			[['env', 'get', 'k', '--secre'], 'pr env get ', '--secre'],
			[['env', 'get', '--json'], 'pr env get ', '--json'],
			[['--json', 'bogus'], 'pr ', '--json'],
			[['--secre'], 'pr ', '--secre'],
			[['logs', '-x'], 'pr logs ', '-x'],
		] as const)
			expect({ argv, ...(await run(argv, plain)) }).toEqual({
				argv,
				code: 2,
				stdout: '',
				stderr: refusedWith(usage, word),
			});
	});
});

describe('a refusal under --json', () => {
	const answered = async (
		argv: readonly string[],
		defined = withJson,
	): Promise<unknown> => {
		const { stdout } = await run(argv, defined);
		expect(stdout.trimEnd().split('\n')).toHaveLength(1);
		return JSON.parse(stdout);
	};

	test('answers try as data beside the reason alone, each spelling a Try: line on stderr, and no try where there is no spelling', async () => {
		const word = await run(['--json', 'spec', 'x', 'log'], withJson);
		expect(word.stderr).toEqual(
			refusedWith('pr spec ', 'log', [
				'pr spec <SPEC> task log',
				'pr audit log',
			]),
		);
		expect(JSON.parse(word.stdout)).toEqual({
			error: UNEXPECTED('log'),
			try: ['pr spec <SPEC> task log', 'pr audit log'],
		});
		expect(await answered(['audit', 'lgo', '--json'])).toEqual({
			error: UNEXPECTED('lgo'),
			try: ['pr audit log --json'],
		});
		expect(
			await answered([
				'spec',
				'x',
				'task',
				'log',
				'--json',
				'--txt',
				'x',
			]),
		).toEqual({
			error: UNEXPECTED('--txt'),
			try: ['pr spec x task log --json --text x'],
		});
		expect(await answered(['--json', 'nosuch'])).toEqual({
			error: UNEXPECTED('nosuch'),
		});
	});

	test("answers a usage error's detail and a refusal's try as data, its spellings under its reason on stderr", async () => {
		expect(await answered(['--json', 'env', 'get', 'HOME'])).toEqual({
			error: 'HOME is not read here',
			detail: ["it is the shell's"],
		});
		const kept = await run(['env', 'dump', '--secret'], withJson);
		expect(kept).toEqual({
			code: 3,
			stdout: '',
			stderr:
				'error: secrets stay put\nTry: pr env get KEY\nTry: pr logs\n',
		});
		const asked = await run(
			['--json', 'env', 'dump', '--secret'],
			withJson,
		);
		expect(asked.stderr).toBe(kept.stderr);
		expect(JSON.parse(asked.stdout)).toEqual({
			error: 'secrets stay put',
			try: SPELLINGS,
		});
	});

	test('answers try as data where a leaf takes --json itself, and nothing where the run lands on no leaf of a program that declares none', async () => {
		expect(
			await answered(['env', 'dump', '--json', '--secert'], plain),
		).toEqual({
			error: UNEXPECTED('--secert'),
			try: ['pr env dump --json --secret'],
		});
		expect(
			await answered(['env', 'dump', '--secret', '--json'], plain),
		).toEqual({
			error: 'secrets stay put',
			try: SPELLINGS,
		});
		for (const argv of [
			['--json', 'bogus'],
			['env', '--json', 'gte'],
			['env', 'get', 'k', '--json'],
			['env', 'dump', '--secert', '--', '--json'],
		])
			expect({ argv, ...(await run(argv, plain)) }).toMatchObject({
				argv,
				code: 2,
				stdout: '',
			});
	});

	test("answers a program's own JSON refusal in place of the default: what its refusalJson makes of the report", async () => {
		const own = spelling({
			globals: { json: true },
			refusalJson: report => ({ schema: 'pr.error.v2', ...report }),
		});
		expect(
			await answered(['--json', 'spec', 'x', 'land'], own),
		).toEqual({
			schema: 'pr.error.v2',
			message: UNEXPECTED('land'),
			detail: [],
			try: ['pr spec <SPEC> task land'],
			code: 2,
			usage: true,
		});
		expect(
			await answered(['--json', 'env', 'get', 'HOME'], own),
		).toEqual({
			schema: 'pr.error.v2',
			message: 'HOME is not read here',
			detail: ["it is the shell's"],
			try: [],
			code: 2,
			usage: true,
		});
		expect(
			await answered(['--json', 'env', 'dump', '--secret'], own),
		).toEqual({
			schema: 'pr.error.v2',
			message: 'secrets stay put',
			detail: [],
			try: SPELLINGS,
			code: 3,
			usage: false,
		});
		expect((await run(['env', 'dump', '--secret'], own)).stdout).toBe(
			'',
		);
	});
});
