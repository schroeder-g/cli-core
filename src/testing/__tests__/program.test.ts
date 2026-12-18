import { describe, expect, test } from 'bun:test';

import { builders } from '../../core/tree/builders.ts';
import type { Context } from '../../core/command.ts';
import { until } from '../../process/ports.ts';
import { config, fixture, run } from '../../core/__tests__/fixture.ts';
import {
	candidates,
	fixtureTree,
	hermetic,
	printedHelp,
	runCaptured,
	startCaptured,
	usageError,
} from '../index.ts';

const { leaf } = builders<Context>();

const terminals = leaf({
	name: 'terminals',
	description: 'Print which streams claim a terminal.',
	plan: () => ({
		describe: () => ['print which streams claim a terminal'],
		run: ({ stdin, stdout, stderr }) => {
			stdout.write(
				`${[stdin, stdout, stderr].map(stream => stream.isTTY === true).join(' ')}\n`,
			);
			return 0;
		},
	}),
});

let release = () => {};

const held = leaf({
	name: 'held',
	description: 'Print, then wait until released.',
	plan: () => ({
		describe: () => ['wait until released'],
		run: async ({ stdout, stderr }) => {
			stdout.write('ready\n');
			stderr.write('waiting\n');
			await new Promise<void>(resolve => {
				release = resolve;
			});
			stdout.write('done\n');
			return 0;
		},
	}),
});

const options = {
	load: hermetic(config),
	program: fixtureTree(terminals, held),
};

describe('runCaptured', () => {
	test('runs off a terminal unless asked, and on one with all three streams under tty', async () => {
		const off = await runCaptured(fixture.run, ['terminals'], options);
		expect(off).toEqual({
			code: 0,
			stdout: 'false false false\n',
			stderr: '',
		});
		const on = await runCaptured(fixture.run, ['terminals'], options, {
			tty: true,
		});
		expect(on.stdout).toBe('true true true\n');
	});

	test('takes the streams piped names off the terminal under tty', async () => {
		const piped = await runCaptured(
			fixture.run,
			['terminals'],
			options,
			{
				tty: true,
				piped: ['stdin', 'stderr'],
			},
		);
		expect(piped.stdout).toBe('false true false\n');
	});
});

describe('startCaptured', () => {
	test('reads the streams while the run goes on, then answers its end', async () => {
		const started = startCaptured(fixture.run, ['held'], options);
		expect(
			await until(() => started.stdout() === 'ready\n', 2_000),
		).toBe(true);
		expect(started.stderr()).toBe('waiting\n');
		release();
		expect(await started.done).toEqual({
			code: 0,
			stdout: 'ready\ndone\n',
			stderr: 'waiting\n',
		});
	});
});

describe('usageError', () => {
	const load = { load: hermetic(config) };

	test("is the run a mistake prints: the usage of the words' own help, then the error, exit 2", async () => {
		const unknown = 'Unexpected option or argument: "--nope".';
		expect(await run(['dev', 'start', '--nope'])).toEqual(
			await usageError(fixture.run, ['dev', 'start'], unknown, load),
		);
	});

	test('takes the root usage from below the brief its help opens with', async () => {
		const unknown = 'Unexpected option or argument: "nope".';
		expect(await run(['--nope'])).toEqual(
			await usageError(
				fixture.run,
				[],
				unknown.replace('nope', '--nope'),
				load,
			),
		);
	});

	test('takes the lines after the error, and equals the run that prints them', async () => {
		expect(await run(['nope'])).toEqual(
			await usageError(
				fixture.run,
				[],
				'Unexpected option or argument: "nope".',
				load,
				['Find a command: fx help <word>'],
			),
		);
		expect(await run(['dev', 'strat'])).toEqual(
			await usageError(
				fixture.run,
				['dev'],
				'Unexpected option or argument: "strat".',
				load,
				['Try: fx dev start'],
			),
		);
	});

	test('fails for words whose help prints no usage', async () => {
		await expect(
			usageError(fixture.run, ['nope'], 'unused', load),
		).rejects.toThrow('nope --help printed no usage');
	});
});

describe('printedHelp', () => {
	const load = { load: hermetic(config) };

	test('is what `<words> --help` prints to stdout, run in this process: a leaf\u2019s page, a group\u2019s and the root\u2019s', async () => {
		for (const words of [['dev', 'start'], ['dev'], []])
			expect(await printedHelp(fixture.run, words, load)).toBe(
				(await run([...words, '--help'])).stdout,
			);
		expect(
			await printedHelp(fixture.run, ['dev', 'start'], load),
		).toContain('Usage: fx dev start');
	});

	test('throws where the help exits non-zero, naming the words, the code and what stderr held', async () => {
		await expect(
			printedHelp(fixture.run, ['dev', 'strat'], load),
		).rejects.toThrow(/^dev strat --help exited 2: [^]*strat/);
	});
});

describe('candidates', () => {
	test("reads a completion's output as each candidate's name and description", async () => {
		const { stdout } = await run(['completion', 'zsh', 'dev', '']);
		expect(candidates(stdout)).toEqual([
			{ name: 'start', description: 'Start it.' },
			{ name: 'stop', description: 'Stop it.' },
			{ name: '-h', description: '' },
			{ name: '--help', description: '' },
		]);
	});
});
