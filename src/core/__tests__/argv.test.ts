import { describe, expect, test } from 'bun:test';

import { drive, hermetic, open, shown } from '../../testing/index.ts';
import {
	argvReader,
	configFromArgv,
	isGlobal,
	levelFromArgv,
	RESERVED_WORDS,
	valuedOptions,
} from '../argv.ts';
import { config, fixture, LOADS, run } from './fixture.ts';

const ENTER = '\r';

const DOWN = '\u001b[B';

const { words, landed, optionTokens, bare, plainWords, wantsHelp } =
	fixture.reader;

/** A loader that records each path it is asked for and reads none. */
const recording = () => {
	const asked: (string | undefined)[] = [];
	return {
		asked,
		load: (path: string | undefined) => {
			asked.push(path);
			return hermetic(config)(undefined);
		},
	};
};

/** Whether the tree for `argv` loads the routed group. */
const loadsLazy = async (argv: readonly string[], tty?: boolean) => {
	LOADS.length = 0;
	await fixture.tree(argv, tty);
	return LOADS.length > 0;
};

describe('words', () => {
	test("the command words, past every option and a valued one's value", () => {
		const argv = ['-q', 'dev', 'start', '-s', 'nowhere', '--fresh'];
		expect(words(argv)).toEqual(['dev', 'start']);
		expect(plainWords(argv)).toEqual([]);
		expect(plainWords(['-q', 'dev'])).toEqual(['dev']);
	});
});

describe('landed', () => {
	test('the command words, each -- kept with the word it quotes', () => {
		const argv = [
			'-q',
			'spec',
			'--',
			'--weird',
			'dev',
			'-s',
			'nowhere',
			'start',
			'--fresh',
		];
		expect(landed(argv)).toEqual([
			'spec',
			'--',
			'--weird',
			'dev',
			'start',
		]);
		expect(words(argv)).toEqual(['spec', 'dev', 'start']);
		expect(landed(['spec', '--'])).toEqual(['spec', '--']);
		expect(landed(['spec', '--', '-s', 'x'])).toEqual([
			'spec',
			'--',
			'-s',
			'x',
		]);
	});
});

describe('valuedOptions', () => {
	test('every option that takes a value, under every command', () => {
		const valued = valuedOptions(fixture.build().usage);
		for (const name of ['--config', '-s', '--service', '-e', '--env'])
			expect(valued.has(name)).toBe(true);
		for (const name of ['--fresh', '--dry-run', '-q', '--help'])
			expect(valued.has(name)).toBe(false);
	});
});

describe('loads a routed group', () => {
	test('for a run naming it, past the globals and --', async () => {
		expect(await loadsLazy(['infra', 'up', '-e', 'staging'])).toBe(
			true,
		);
		expect(
			await loadsLazy(['--dry-run', '--config', 'x', '-vv', 'infra']),
		).toBe(true);
		expect(await loadsLazy(['--dry-run', '--', 'infra'])).toBe(true);
		expect(await loadsLazy(['--config', 'infra', 'dev'])).toBe(false);
		expect(await loadsLazy(['dev', 'start'])).toBe(false);
	});

	test('for the builder at it or at the root, and never for help on it', async () => {
		expect(await loadsLazy(['help', 'infra'])).toBe(false);
		expect(await loadsLazy(['infra', '--help'])).toBe(false);
		expect(await loadsLazy(['help', 'infra', 'up'])).toBe(true);
		expect(await loadsLazy(['i'])).toBe(true);
		expect(await loadsLazy(['i', 'infra'])).toBe(true);
		expect(await loadsLazy(['i', 'dev'])).toBe(false);
	});

	test('for a completion request whose words pass it, never one at it', async () => {
		expect(
			await loadsLazy(['completion', 'zsh', 'infra', 'up', '']),
		).toBe(true);
		expect(await loadsLazy(['completion', 'zsh', 'infra', ''])).toBe(
			false,
		);
		expect(
			await loadsLazy(['completion', 'bash', 'dev', 'start', '']),
		).toBe(false);
		expect(await loadsLazy(['completion', 'zsh'])).toBe(false);
	});

	test("never for an option's value, which is no command word", async () => {
		expect(
			await loadsLazy(['completion', 'zsh', '-s', 'infra', 'up', '']),
		).toBe(false);
		expect(
			await loadsLazy(['dev', 'start', '--service', 'infra']),
		).toBe(false);
		expect(await loadsLazy(['-e', 'infra'])).toBe(false);
	});

	test('for globals alone on a terminal, which open the builder', async () => {
		expect(await loadsLazy([], true)).toBe(true);
		expect(await loadsLazy(['-vv'], true)).toBe(true);
		expect(await loadsLazy([])).toBe(false);
		expect(await loadsLazy(['--dry-run'], true)).toBe(false);
	});
});

describe('optionTokens', () => {
	test('keeps every option with the value a valued one takes', () => {
		expect(
			optionTokens([
				'--config',
				'x',
				'dev',
				'start',
				'-s',
				'api,web',
				'--fresh',
				'--dry-run',
			]),
		).toEqual([
			'--config',
			'x',
			'-s',
			'api,web',
			'--fresh',
			'--dry-run',
		]);
	});
});

describe('wantsHelp', () => {
	test('either spelling before --, or the help command', () => {
		expect(wantsHelp(['-h'])).toBe(true);
		expect(wantsHelp(['dev', 'start', '--help'])).toBe(true);
		expect(wantsHelp(['help', 'infra'])).toBe(true);
		expect(
			wantsHelp(['infra', 'up', '-e', 'staging', '--', '-h']),
		).toBe(false);
		expect(wantsHelp(['dev', 'start'])).toBe(false);
	});

	test("never reads a valued option's value as a help flag", () => {
		expect(wantsHelp(['dev', 'start', '-s', '-h'])).toBe(false);
		expect(wantsHelp(['doctor', '--env', '--help'])).toBe(false);
		expect(wantsHelp(['--config', '-h', 'dev'])).toBe(false);
		expect(wantsHelp(['dev', 'start', '-s', 'api', '-h'])).toBe(true);
	});

	test('a run whose option takes -h for its value loads the config', async () => {
		const loader = recording();
		const { code } = await run(['doctor', '--env', '-h'], {
			load: loader.load,
		});
		expect(code).toBe(0);
		expect(loader.asked).toStrictEqual([undefined]);
	});
});

describe('isGlobal', () => {
	test('every option the root takes, in either form, help among them', () => {
		for (const token of [
			'--dry-run',
			'--config',
			'--config=fx.toml',
			'-q',
			'--quiet',
			'-v',
			'-vvv',
			'--verbose',
			'-h',
			'--help',
		])
			expect(isGlobal(token)).toBe(true);
		for (const token of [
			'--fresh',
			'-s',
			'--configs',
			'dev',
			'--',
			'-',
		])
			expect(isGlobal(token)).toBe(false);
	});

	test('the globals alone, or with the command words, past --config=FILE', () => {
		expect(bare(['--config=fx.toml', '-q'])).toBe(true);
		expect(plainWords(['--config=fx.toml', 'dev'])).toEqual(['dev']);
	});

	test("a program's declared globals, and no other program's", () => {
		const declared = { json: true, yes: true };
		for (const token of ['--json', '--yes'])
			expect([isGlobal(token), isGlobal(token, declared)]).toEqual([
				false,
				true,
			]);
		expect(isGlobal('--yes', { json: true })).toBe(false);
		const reader = argvReader(
			valuedOptions(fixture.build().usage),
			declared,
		);
		expect(reader.bare(['--json'])).toBe(true);
		expect(reader.bare(['--yes', '-q'])).toBe(true);
		expect(reader.plainWords(['--yes', 'dev'])).toEqual(['dev']);
		expect(reader.plainWords(['dev', '--json'])).toEqual(['dev']);
		expect(bare(['--json'])).toBe(false);
		expect(plainWords(['--yes', 'dev'])).toEqual([]);
	});

	test('a help flag still asks for help, never for the builder or a screen', () => {
		expect(bare(['--help'])).toBe(false);
		expect(plainWords(['dev', '-h'])).toEqual([]);
	});
});

describe('bare', () => {
	test("a valued global's value keeps the argv bare and plain, whatever it reads as", () => {
		expect(bare(['--config', 'fx.toml', '-q'])).toBe(true);
		expect(bare(['--config', '-h'])).toBe(true);
		expect(bare(['-e', 'staging'])).toBe(false);
		expect(plainWords(['--config', 'fx.toml', 'dev'])).toEqual(['dev']);
		expect(plainWords(['--config', '-h', 'dev'])).toEqual(['dev']);
	});

	test('globals alone open the builder on a terminal, --config in either form', async () => {
		for (const argv of [
			['--config', 'fx.toml'],
			['--config=fx.toml'],
		]) {
			const loader = recording();
			const { result } = await drive(
				open((stdin, stderr) =>
					run(argv, {
						stdin,
						stdout: stderr,
						stderr,
						load: loader.load,
					}),
				),
				[
					shown('❯ infra', DOWN),
					shown('❯ dev', DOWN),
					shown('❯ doctor', ENTER),
					shown('-e, --env ENV', ENTER),
					shown('--dry-run', ENTER),
					shown('--config FILE', ENTER),
					shown('-q, --quiet', ENTER),
					shown('-v, --verbose', ENTER),
					shown('Run it?', 'y'),
				],
			);
			expect(result.code).toBe(0);
			expect(loader.asked).toEqual(['fx.toml']);
		}
	});
});

describe('RESERVED_WORDS', () => {
	test("each is a command the root lists beside the program's", async () => {
		const { stdout } = await run(['--help']);
		const listed = stdout.split('\nCommands:\n')[1]?.split('\n\n')[0];
		for (const word of RESERVED_WORDS)
			expect(listed).toMatch(new RegExp(`^  ${word} `, 'm'));
	});
});

describe('levelFromArgv', () => {
	test('reads the level flags wherever they stand', () => {
		expect(levelFromArgv([])).toBe('info');
		expect(levelFromArgv(['dev', '-v'])).toBe('debug');
		expect(levelFromArgv(['-vv', 'infra', '--help'])).toBe('trace');
		expect(levelFromArgv(['--verbose', '--verbose', '--verbose'])).toBe(
			'trace',
		);
		expect(levelFromArgv(['-q', '-vv'])).toBe('error');
		expect(levelFromArgv(['--', '-vv'])).toBe('info');
	});
});

describe('configFromArgv', () => {
	test('reads the file --config names, before -- only', () => {
		expect(configFromArgv(['dev'])).toBeUndefined();
		expect(configFromArgv(['--config', 'fx.toml', 'dev'])).toBe(
			'fx.toml',
		);
		expect(
			configFromArgv(['dev', '--', '--config', 'x']),
		).toBeUndefined();
	});

	test('reads --config=FILE too, the first one written winning', () => {
		expect(configFromArgv(['--config=fx.toml', 'dev'])).toBe('fx.toml');
		expect(configFromArgv(['--config=a', '--config', 'b'])).toBe('a');
		expect(configFromArgv(['--config', 'a', '--config=b'])).toBe('a');
		expect(configFromArgv(['--config='])).toBe('');
		expect(configFromArgv(['dev', '--', '--config=x'])).toBeUndefined();
	});

	test("a group's screen loads the file --config=FILE names", async () => {
		const loader = recording();
		const opened = await run(
			['--config=fx.toml', 'dev'],
			{ load: loader.load },
			{ tty: true },
		);
		expect(opened.stdout).toBe('the dev screen\n');
		expect(loader.asked).toEqual(['fx.toml']);
	});
});
