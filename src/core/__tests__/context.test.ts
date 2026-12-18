import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { object, option, string } from '../../args/index.ts';
import type { Environment, LogLevel } from '../../index.ts';
import {
	capture,
	fixtureTree,
	runCaptured,
	screen,
	testContext,
} from '../../testing/index.ts';
import { builders } from '../builders.ts';
import type { Context } from '../command.ts';
import type { Config } from '../config.ts';
import { log } from '../logging.ts';
import { config, run, session } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';
import { programs } from './programs.ts';

/** The levels a run logs at, lowest first. */
const LOG_LEVELS: readonly LogLevel[] = [
	'trace',
	'debug',
	'info',
	'warning',
	'error',
];

/** A home no run finds a config under. */
const HOME_NOWHERE = join(tmpdir(), 'cli-context-no-home');

const { leaf } = builders<Context>();

const telling = fixtureTree(
	leaf({
		name: 'tell',
		description: 'Writes a line to each stream and its colours.',
		plan: () => ({
			readOnly: true,
			run: ctx => {
				ctx.out(`out ${ctx.colour.out}`);
				ctx.err(`err ${ctx.colour.err}`);
				return 0;
			},
		}),
	}),
);

describe("a context's line writers", () => {
	test('write one line to stdout and one to stderr', async () => {
		expect(await run(['tell'], { program: telling })).toEqual({
			code: 0,
			stdout: 'out false\n',
			stderr: 'err false\n',
		});
	});

	test('colour a stream on a terminal unless NO_COLOR names a value', async () => {
		const stdout = screen();
		const { stderr } = await run(['tell'], {
			program: telling,
			stdout,
			env: {},
		});
		expect(stdout.text()).toBe('out true\n');
		expect(stderr).toBe('err false\n');
		const painted = screen();
		await run(['tell'], {
			program: telling,
			stdout: painted,
			env: { NO_COLOR: '' },
		});
		expect(painted.text()).toBe('out true\n');
		const plain = screen();
		await run(['tell'], {
			program: telling,
			stdout: plain,
			env: { NO_COLOR: '1' },
		});
		expect(plain.text()).toBe('out false\n');
	});

	test("are a test context's too, over the streams and env it is given", () => {
		const stdout = capture();
		const stderr = screen();
		const ctx = testContext('/', { stdout, stderr });
		ctx.out('to out');
		ctx.err('to err');
		expect(stdout.text()).toBe('to out\n');
		expect(stderr.text()).toBe('to err\n');
		expect(ctx.colour).toEqual({ out: false, err: true });
		expect(
			testContext('/', { stderr: screen(), env: { NO_COLOR: '1' } })
				.colour.err,
		).toBe(false);
	});
});

/** Each context a hook read: the hook, its level and its config file. */
const heard: {
	readonly hook: string;
	readonly level: LogLevel;
	readonly configFile: string;
}[] = [];

/** Records what `ctx` carries for `hook`, then logs once at each level. */
const hearing = (hook: string, ctx: Context) => {
	heard.push({ hook, level: ctx.level, configFile: ctx.configFile });
	for (const level of LOG_LEVELS) log[level](`${hook} at ${level}`);
};

const over = programs(config).over<Context>();

/** A group loaded on demand, whose leaf takes a valued `-e`. */
const crate = over.group({
	name: 'crate',
	description: 'A crate.',
	commands: [
		over.leaf({
			name: 'open',
			description: 'Open it.',
			args: object({ env: option('-e', string({ metavar: 'ENV' })) }),
			plan: (_, ctx) => {
				hearing('leaf', ctx);
				return { steps: [] };
			},
		}),
	],
});

/**
 * `lv shelf SHELF [show]`, a screen at the shelf, an unknown word
 * looked up as a shelf, `crate open -e ENV`, routed, and `where`, a
 * tolerant leaf.
 */
const listening = over.program({
	name: 'lv',
	commands: [
		{
			name: 'crate',
			description: 'A crate.',
			group: {
				whole: () => crate,
				members: [{ name: 'open', description: 'Open it.' }],
			},
		},
		over.operandGroup({
			name: 'shelf',
			description: 'One shelf.',
			operand: {
				metavar: 'SHELF',
				value: string({ metavar: 'SHELF' }),
			},
			commands: [
				over.leaf({
					name: 'show',
					description: 'Show it.',
					plan: (_, ctx) => {
						hearing('leaf', ctx);
						return { steps: [] };
					},
				}),
			],
			over: ctx => ctx,
			screen: ctx => {
				hearing('screen', ctx);
				return 0;
			},
		}),
		over.leaf({
			name: 'where',
			description: 'Say where its config is.',
			tolerant: true,
			plan: (_, ctx) => {
				hearing('where', ctx);
				return { steps: [] };
			},
		}),
	],
	fallback: {
		group: 'shelf',
		lookup: (word, ctx) => {
			hearing('lookup', ctx);
			return { words: [word, 'show'] };
		},
		explain: () => '',
	},
	session,
});

/** What each hook of one run of `argv` heard, and what it logged. */
const listened = async (
	argv: readonly string[],
	{ env = {}, tty = false }: { env?: Environment; tty?: boolean } = {},
) => {
	heard.length = 0;
	const ran = await runCaptured(
		listening.run,
		argv,
		{ env: { HOME: HOME_NOWHERE, ...env } },
		{ tty },
	);
	return { ...ran, heard: [...heard] };
};

describe('the context carries the level the run logs at', () => {
	const flags: readonly (readonly [readonly string[], LogLevel])[] = [
		[['-q'], 'error'],
		[[], 'info'],
		[['-v'], 'debug'],
		[['-vv'], 'trace'],
	];

	test.each([
		['a leaf', ['shelf', 'a', 'show'], false, ['leaf']],
		['a screen', ['shelf', 'a'], true, ['screen']],
		["a fallback's lookup", ['a'], false, ['lookup', 'leaf']],
	] as const)(
		'%s, at the level its log lines are written from',
		async (_, words, tty, hooks) => {
			for (const [typed, level] of flags) {
				const ran = await listened([...typed, ...words], { tty });
				expect(ran.heard.map(({ hook }) => hook)).toEqual([...hooks]);
				for (const { hook, level: read } of ran.heard) {
					expect(read).toBe(level);
					// The lowest level a line was logged at is the level
					// logging is configured at.
					const logged = LOG_LEVELS.find(at =>
						ran.stderr.includes(`${at}: ${hook} at ${at}\n`),
					);
					expect(logged).toBe(read);
				}
			}
		},
	);

	test('a leaf past a value its loaded group reads, not the level the words read before the load', async () => {
		// Before the load `-v` reads as verbose; the loaded leaf reads it
		// as `-e`'s value.
		const ran = await listened(['crate', 'open', '-e', '-v']);
		expect(ran.code).toBe(0);
		expect(ran.heard.map(({ level }) => level)).toEqual(['info']);
		expect(ran.stderr).not.toContain('debug: leaf at debug');
	});
});

describe('the context carries the config file the run names', () => {
	const named = join(tmpdir(), 'cli-context-variable.toml');

	test('the file --config names, against the process directory', async () => {
		const ran = await listened(['--config', './absent.toml', 'where'], {
			env: { FIXTURE_CONFIG: named },
		});
		expect(ran.code).toBe(0);
		expect(ran.heard).toEqual([
			expect.objectContaining({ configFile: resolve('absent.toml') }),
		]);
	});

	test("the file the program's variable names, with no --config", async () => {
		for (const variable of [named, './relative.toml']) {
			const ran = await listened(['where'], {
				env: { FIXTURE_CONFIG: variable },
			});
			expect(ran.code).toBe(0);
			expect(ran.heard).toEqual([
				expect.objectContaining({ configFile: resolve(variable) }),
			]);
		}
	});

	test('the default location under neither', async () => {
		const ran = await listened(['where']);
		expect(ran.code).toBe(0);
		expect(ran.heard).toEqual([
			expect.objectContaining({
				configFile: join(
					HOME_NOWHERE,
					'.config',
					'fixture',
					'config.toml',
				),
			}),
		]);
	});
});

describe("a context's level and config file, as members", () => {
	test('a test context carries info and a file under its root, an override winning', () => {
		expect(testContext('/r')).toMatchObject({
			level: 'info',
			configFile: join('/r', 'config.toml'),
		});
		expect(
			testContext('/r', {
				level: 'debug',
				configFile: '/elsewhere.toml',
			}),
		).toMatchObject({ level: 'debug', configFile: '/elsewhere.toml' });
	});

	test('a context without either, and a config without fileOf, fail to type-check', () => {
		const { level: _level, ...unleveled } = testContext('/r');
		// @ts-expect-error a context requires the level it logs at
		const noLevel: Context = unleveled;
		const { configFile: _file, ...unfiled } = testContext('/r');
		// @ts-expect-error a context requires the config file it names
		const noFile: Context = unfiled;
		const { fileOf: _fileOf, ...unlocated } = config;
		// @ts-expect-error a config requires fileOf
		const noFileOf: Config<FixtureConfig> = unlocated;
		expect('level' in noLevel).toBe(false);
		expect('configFile' in noFile).toBe(false);
		expect('fileOf' in noFileOf).toBe(false);
	});
});
