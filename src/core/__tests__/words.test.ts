import { beforeEach, describe, expect, test } from 'bun:test';

import { object, option, optional, string } from '../../args/index.ts';
import {
	drive,
	hermetic,
	open,
	runCaptured,
	shown,
} from '../../testing/index.ts';
import type { Run } from '../../testing/index.ts';
import type { Context, Operand } from '../command.ts';
import { Refusal } from '../errors.ts';
import { commands } from '../program.ts';
import type { RunProgramOptions } from '../program.ts';
import type { Purpose } from '../routes.ts';
import type { ProgramRun } from '../run.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

const ENTER = '\r';

const DOWN = '\u001b[B';

/**
 * What the rewrite expands: `@go` to `g go`, and `old`, a retired
 * verb, to `go`. Its output holds neither, so it leaves that alone.
 */
const SHORTHAND: Readonly<Record<string, readonly string[]>> = {
	'@go': ['g', 'go'],
	old: ['go'],
};

/** One call of the rewrite: the argv, the run and the purpose. */
interface Call {
	readonly argv: readonly string[];
	readonly run: ProgramRun;
	readonly purpose: Purpose;
}

const calls: Call[] = [];

/** Each run the session was handed, one per inner run. */
const runs: ProgramRun[] = [];

beforeEach(() => {
	calls.length = 0;
	runs.length = 0;
});

interface TaskContext extends Context {
	readonly task: Operand<string>;
}

const root = commands(config).over();

const tasks = commands(config).over<TaskContext>();

const tag = optional(option('--tag', string({ metavar: 'TAG' })));

/**
 * `wp g go [--tag TAG]` and `wp g old`, `g`'s screen running what the
 * test hands it; `wp task TASK show`, `show` its alone verb, and a
 * fallback that reads a root word starting `T` as a task.
 */
/** What `g`'s screen does with the run it can start again. */
type Opening = (
	run: (argv: readonly string[]) => Promise<number>,
) => Promise<number>;

const program = (
	screen: Opening,
	words: (argv: readonly string[]) => readonly string[] = argv =>
		argv.flatMap(word => SHORTHAND[word] ?? [word]),
) =>
	root.program({
		name: 'wp',
		commands: [
			root.group({
				name: 'g',
				description: 'Go somewhere.',
				commands: [
					root.leaf({
						name: 'go',
						description: 'Go.',
						args: object({ tag }),
						plan: ({ tag: given }) => ({
							readOnly: true,
							run: ctx => {
								ctx.out(`ran go ${given ?? '-'}`);
								return 0;
							},
						}),
					}),
					root.leaf({
						name: 'old',
						description: 'Go, as it was once spelled.',
						plan: () => ({
							readOnly: true,
							run: ctx => {
								ctx.out('ran old');
								return 0;
							},
						}),
					}),
				],
				screen: (_ctx, running) => screen(next => running.run(next)),
			}),
			root.operandGroup({
				name: 'task',
				description: 'Read one task.',
				operand: {
					metavar: 'TASK',
					value: string({ metavar: 'TASK' }),
				},
				commands: [
					tasks.leaf({
						name: 'show',
						description: 'Show it.',
						plan: () => ({
							readOnly: true,
							run: ctx => {
								ctx.out(`show ${ctx.task.word}`);
								return 0;
							},
						}),
					}),
				],
				over: (ctx, typed) => ({ ...ctx, task: typed }),
				alone: 'show',
			}),
		],
		fallback: {
			group: 'task',
			lookup: word =>
				word.startsWith('T') ? { words: [word] } : { none: true },
			explain: note => `no task ${note.word}`,
		},
		refusal: (report, write) => write(`refused: ${report.message}`),
		words: (argv, run, purpose) => {
			calls.push({ argv: [...argv], run, purpose });
			return words(argv);
		},
		session: ({ run }) => {
			runs.push(run);
			return { context: base => base };
		},
	});

const nothingOpens = () => Promise.resolve(0);

const opts: RunProgramOptions<Context, FixtureConfig> = {
	load: hermetic(config),
};

const ran = (
	argv: readonly string[],
	screen: Opening = nothingOpens,
	tty = false,
): Promise<Run> =>
	runCaptured(program(screen).run, argv, opts, { tty });

/** Every call was handed the one run the session was handed. */
const oneRun = () => {
	const [first] = runs;
	expect(first).toBeDefined();
	for (const { run } of calls) expect(run).toBe(first as ProgramRun);
	for (const run of runs) expect(run).toBe(first as ProgramRun);
};

describe('words rewrites what a caller hands in', () => {
	test("words rewrites what a caller hands in: run(argv)'s route and parse follow the rewrite", async () => {
		expect(await ran(['@go', '--tag', 'x'])).toMatchObject({
			code: 0,
			stdout: 'ran go x\n',
		});
		expect(calls.map(({ argv, purpose }) => [argv, purpose])).toEqual([
			[['@go', '--tag', 'x'], 'run'],
		]);
		oneRun();
	});

	test("words rewrites what a caller hands in: run(argv)'s help follows the rewrite", async () => {
		for (const argv of [
			['help', '@go'],
			['@go', '--help'],
		]) {
			calls.length = 0;
			const page = await ran(argv);
			expect(page.code).toBe(0);
			expect(page.stdout).toContain('wp g go');
			expect(page.stdout).toContain('--tag TAG');
			expect(
				calls.map(({ argv: given, purpose }) => [given, purpose]),
			).toEqual([[argv, 'help']]);
		}
	});

	test("words rewrites what a caller hands in: a screen's program.run(argv), the run's globals first", async () => {
		const screened = await ran(
			['-q', 'g'],
			run => run(['@go', '--tag', 'y']),
			true,
		);
		expect(screened).toMatchObject({ code: 0, stdout: 'ran go y\n' });
		expect(calls.map(({ argv, purpose }) => [argv, purpose])).toEqual([
			[['-q', 'g'], 'run'],
			[['-q', '@go', '--tag', 'y'], 'run'],
		]);
		oneRun();
	});

	test("words rewrites what a caller hands in: the builder's assembled form", async () => {
		const built = await drive(
			open((stdin, stderr) =>
				program(nothingOpens).run(['i', 'g'], {
					...opts,
					stdin,
					stdout: stderr,
					stderr,
				}),
			),
			[
				shown('❯ go', DOWN),
				shown('❯ old', ENTER),
				shown('--dry-run', ENTER),
				shown('--config FILE', ENTER),
				shown('-q, --quiet', ENTER),
				shown('-v, --verbose', ENTER),
				shown('Run it?', 'y'),
			],
			{ timeoutMs: 2000 },
		);
		expect(built.result).toBe(0);
		// The form assembled `g old`; the rewrite ran `g go`.
		expect(built.screen).toContain('ran go -');
		expect(built.screen).not.toContain('ran old');
		expect(calls.map(({ argv, purpose }) => [argv, purpose])).toEqual([
			[['i', 'g'], 'build'],
			[['g', 'old'], 'run'],
		]);
		oneRun();
	});
});

describe('words leaves a derived argv alone', () => {
	test("words leaves a derived argv alone: a fallback's argv and an alone verb's", async () => {
		expect(await ran(['T1'])).toMatchObject({
			code: 0,
			stdout: 'show T1\n',
		});
		expect(calls.map(({ argv }) => argv)).toEqual([['T1']]);
		calls.length = 0;
		expect(await ran(['task', 'T2'])).toMatchObject({
			code: 0,
			stdout: 'show T2\n',
		});
		expect(calls.map(({ argv }) => argv)).toEqual([['task', 'T2']]);
	});
});

describe("words rewrites a completion's words", () => {
	test("words rewrites a completion's words: the shorthand, never the partial", async () => {
		const completed = await ran(['completion', 'bash', '@go', '--t']);
		expect(completed.code).toBe(0);
		expect(completed.stdout).toContain('--tag');
		expect(calls.map(({ argv, purpose }) => [argv, purpose])).toEqual([
			[['@go'], 'complete'],
		]);
	});
});

describe('a rewrite that throws', () => {
	const throwing = (error: Error) =>
		runCaptured(
			program(nothingOpens, () => {
				throw error;
			}).run,
			['@go'],
			opts,
		);

	test('a rewrite that throws a Refusal ends the run through the refusal hook', async () => {
		expect(await throwing(new Refusal('no such shorthand'))).toEqual({
			code: 2,
			stdout: '',
			stderr: 'refused: no such shorthand\n',
		});
	});

	test('a rewrite that throws any other error exits 1, logged', async () => {
		const broken = await throwing(new Error('the rewrite broke'));
		expect(broken.code).toBe(1);
		expect(broken.stdout).toBe('');
		expect(broken.stderr).toContain('the rewrite broke');
	});
});
