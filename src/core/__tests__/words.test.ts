import { beforeEach, describe, expect, test } from 'bun:test';

import { object, option, optional, string } from '../../args/index.ts';
import {
	drive,
	globalSteps,
	hermetic,
	open,
	runCaptured,
	shown,
} from '../../testing/index.ts';
import type { Run, Step } from '../../testing/index.ts';
import type { LandedWord, Routed } from '../../index.ts';
import { Refusal } from '../errors.ts';
import { log } from '../logging.ts';
import type { ProgramSpec, RunProgramOptions } from '../program.ts';
import type { Purpose } from '../tree/routes.ts';
import type { ProgramRun } from '../run.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';
import { forget, hooked, oneRun, root, taskGroup } from './hooked.ts';
import type { RunContext } from './hooked.ts';

const ENTER = '\r';

const DOWN = '\u001b[B';

/**
 * What the rewrite expands word by word: `@go` to `g go`, `old`, a
 * retired verb, to `go`, and `@v` to `--version`.
 */
const SHORTHAND: Readonly<Record<string, readonly string[]>> = {
	'@go': ['g', 'go'],
	old: ['go'],
	'@v': ['--version'],
};

/**
 * The shorthand expanded, and `g moved` moved to the lazy route
 * `far moved`. Its answer holds none of what it rewrites.
 */
const expand = (argv: readonly string[]): readonly string[] => {
	const words = argv.flatMap(word => SHORTHAND[word] ?? [word]);
	const at = words.indexOf('moved');
	return at > 0 && words[at - 1] === 'g'
		? words.toSpliced(at - 1, 1, 'far')
		: words;
};

/** One call of the rewrite: the argv, the run and the purpose. */
interface Call {
	readonly argv: readonly string[];
	readonly run: ProgramRun<unknown>;
	readonly purpose: Purpose;
}

/** What `g`'s screen does with the run it can start again. */
type Opening = (
	run: (argv: readonly string[]) => Promise<number>,
) => Promise<number>;

beforeEach(forget);

const tag = optional(option('--tag', string({ metavar: 'TAG' })));

/** A leaf that writes `ran <said>`. */
const saying = (name: string, said: string) =>
	root.leaf({
		name,
		description: `Say ${said}.`,
		plan: () => ({
			readOnly: true,
			run: ctx => {
				ctx.out(`ran ${said}`);
				return 0;
			},
		}),
	});

const opts: RunProgramOptions<RunContext, FixtureConfig> = {
	load: hermetic(config),
};

/**
 * `wp g go [--tag TAG]`, `wp g old` and `wp g moved`, `g`'s screen
 * running what `screen` hands it; the lazy route `wp far moved`;
 * `wp task TASK show`, `show` its alone verb, and a fallback that
 * reads a root word starting `T` as a task: `hooked`'s program, whose
 * session records each run it is handed. Each program records its own
 * rewrite's calls.
 */
function rewriting({
	screen = () => Promise.resolve(0),
	words = expand,
}: {
	readonly screen?: Opening;
	readonly words?: (argv: readonly string[]) => readonly string[];
} = {}) {
	const calls: Call[] = [];
	const program = hooked(() => Promise.resolve(0), undefined, {
		name: 'wp',
		globals: { json: true },
		version: () => ({ version: '1.0.0' }),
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
					saying('old', 'old'),
					saying('moved', 'g moved'),
				],
				screen: (_ctx, running) => screen(next => running.run(next)),
			}),
			{
				name: 'far',
				description: 'Loaded when named.',
				group: {
					members: [{ name: 'moved', description: 'Say far moved.' }],
					whole: () =>
						root.group({
							name: 'far',
							description: 'Loaded when named.',
							commands: [saying('moved', 'far moved')],
						}),
				},
			},
			taskGroup(),
		],
		fallback: {
			group: 'task',
			lookup: word =>
				word.startsWith('T') ? { words: [word] } : { none: true },
			explain: note => `no task ${note.word}`,
		},
		refusal: (report, write) => write(`refused: ${report.message}`),
		words: (argv, run, routed) => {
			calls.push({ argv: [...argv], run, purpose: routed.purpose });
			return words(argv);
		},
	});

	return {
		program,
		/** Each call's argv and purpose. */
		called: () => calls.map(({ argv, purpose }) => [argv, purpose]),
		ran: (argv: readonly string[], tty = false): Promise<Run> =>
			runCaptured(program.run, argv, opts, { tty }),
		/** Every call was handed the one run the session was handed. */
		oneRun: () => oneRun(calls.map(({ run }) => run)),
	};
}

/** The builder at `argv`, driven through `steps`, then its globals. */
const building = (
	{ program }: ReturnType<typeof rewriting>,
	argv: readonly string[],
	steps: readonly Step[],
) =>
	drive(
		open((stdin, stderr) =>
			program.run(argv, { ...opts, stdin, stdout: stderr, stderr }),
		),
		[...steps, ...globalSteps({ json: true })],
		{ timeoutMs: 2000 },
	);

describe('words rewrites what a caller hands in', () => {
	test("words rewrites what a caller hands in: run(argv)'s route and parse follow the rewrite", async () => {
		const wp = rewriting();
		expect(await wp.ran(['@go', '--tag', 'x'])).toMatchObject({
			code: 0,
			stdout: 'ran go x\n',
		});
		expect(wp.called()).toEqual([[['@go', '--tag', 'x'], 'run']]);
		wp.oneRun();
	});

	test("words rewrites what a caller hands in: run(argv)'s help follows the rewrite", async () => {
		for (const argv of [
			['help', '@go'],
			['@go', '--help'],
		]) {
			const wp = rewriting();
			const page = await wp.ran(argv);
			expect(page.code).toBe(0);
			expect(page.stdout).toContain('wp g go');
			expect(page.stdout).toContain('--tag TAG');
			expect(wp.called()).toEqual([[argv, 'help']]);
		}
	});

	test("words rewrites what a caller hands in: a description's purpose and --version's", async () => {
		const described = rewriting();
		const page = await described.ran(['help', '@go', '--json']);
		expect(page.code).toBe(0);
		const { leaves } = JSON.parse(page.stdout) as {
			readonly leaves: readonly { readonly path: readonly string[] }[];
		};
		expect(leaves.map(({ path }) => path)).toEqual([['g', 'go']]);
		expect(described.called()).toEqual([
			[['help', '@go', '--json'], 'describe'],
		]);
		const versioned = rewriting();
		expect(await versioned.ran(['@v'])).toMatchObject({
			code: 0,
			stdout: 'version: 1.0.0\n',
		});
		expect(versioned.called()).toEqual([[['@v'], 'run']]);
	});

	test("words rewrites what a caller hands in: a screen's program.run(argv), the run's globals first", async () => {
		const wp = rewriting({ screen: run => run(['@go', '--tag', 'y']) });
		const screened = await wp.ran(['-q', 'g'], true);
		expect(screened).toMatchObject({ code: 0, stdout: 'ran go y\n' });
		expect(wp.called()).toEqual([
			[['-q', 'g'], 'run'],
			[['-q', '@go', '--tag', 'y'], 'run'],
		]);
		wp.oneRun();
	});

	test("words rewrites what a caller hands in: the builder's assembled form", async () => {
		const wp = rewriting();
		const built = await building(
			wp,
			['i', 'g'],
			[shown('❯ go', DOWN), shown('❯ old', ENTER)],
		);
		expect(built.result).toBe(0);
		// The form assembled `g old`; the rewrite ran `g go`.
		expect(built.screen).toContain('ran go -');
		expect(built.screen).not.toContain('ran old');
		expect(wp.called()).toEqual([
			[['i', 'g'], 'builder'],
			[['g', 'old'], 'run'],
		]);
		wp.oneRun();
	});

	test("words rewrites what a caller hands in: the builder's form, globals first, into a route it did not load", async () => {
		const wp = rewriting();
		const built = await building(
			wp,
			['-q', 'i', 'g'],
			[
				shown('❯ go', DOWN),
				shown('❯ old', DOWN),
				shown('❯ moved', ENTER),
			],
		);
		expect(built.result).toBe(0);
		// The form assembled `g moved` under `-q`; the rewrite ran the
		// lazy route's `far moved`, which `i g` did not load.
		expect(built.screen).toContain('ran far moved');
		expect(built.screen).not.toContain('ran g moved');
		expect(wp.called()).toEqual([
			[['-q', 'i', 'g'], 'builder'],
			[['-q', 'g', 'moved'], 'run'],
		]);
		wp.oneRun();
	});
});

describe('words leaves a derived argv alone', () => {
	test("words leaves a derived argv alone: a fallback's argv and an alone verb's", async () => {
		const fellBack = rewriting();
		expect(await fellBack.ran(['T1'])).toMatchObject({
			code: 0,
			stdout: 'show T1\n',
		});
		expect(fellBack.called()).toEqual([[['T1'], 'run']]);
		const alone = rewriting();
		expect(await alone.ran(['task', 'T2'])).toMatchObject({
			code: 0,
			stdout: 'show T2\n',
		});
		expect(alone.called()).toEqual([[['task', 'T2'], 'run']]);
	});
});

describe("words rewrites a completion's words", () => {
	test("words rewrites a completion's words: the shorthand, never the partial", async () => {
		const wp = rewriting();
		const completed = await wp.ran([
			'completion',
			'bash',
			'@go',
			'--t',
		]);
		expect(completed.code).toBe(0);
		expect(completed.stdout).toContain('--tag');
		expect(wp.called()).toEqual([[['@go'], 'complete']]);
	});
});

describe('a rewrite on a screen re-run', () => {
	test('a rewrite that logs on a screen re-run announces only the command that ran', async () => {
		const wp = rewriting({
			screen: run => run(['@go']),
			words: argv => {
				if (argv.includes('@go')) log.warning('expanding @go');
				return expand(argv);
			},
		});
		const screened = await wp.ran(['g'], true);
		expect(screened).toMatchObject({ code: 0, stdout: 'ran go -\n' });
		expect(screened.stderr).toBe('warning: expanding @go\n→ wp g go\n');
	});
});

describe('a rewrite that throws', () => {
	const throwing = (error: Error, argv: readonly string[] = ['@go']) =>
		rewriting({
			words: () => {
				throw error;
			},
		}).ran(argv);

	test('a rewrite that throws a Refusal ends the run through the refusal hook', async () => {
		expect(await throwing(new Refusal('no such shorthand'))).toEqual({
			code: 2,
			stdout: '',
			stderr: 'refused: no such shorthand\n',
		});
	});

	test('a rewrite that throws a Refusal under --json prints its document', async () => {
		const refused = await throwing(new Refusal('no such shorthand'), [
			'--json',
			'@go',
		]);
		expect(refused.code).toBe(2);
		expect(JSON.parse(refused.stdout)).toEqual({
			error: 'no such shorthand',
		});
	});

	test('a rewrite that throws any other error exits 1, logged', async () => {
		const broken = await throwing(new Error('the rewrite broke'));
		expect(broken.code).toBe(1);
		expect(broken.stdout).toBe('');
		expect(broken.stderr).toContain('the rewrite broke');
	});
});

/**
 * `hooked`'s program, `fx spec SPEC show` with a screen at `spec SPEC`
 * and `fx task TASK show`, or `commands` where given, whose `words`
 * records each routed view it is handed and leaves the argv as given.
 */
function viewing(
	commands?: ProgramSpec<RunContext, FixtureConfig>['commands'],
) {
	const views: Routed[] = [];
	const program = hooked(() => Promise.resolve(0), undefined, {
		// Its own commands hold no `spec` for the fallback to read.
		...(commands === undefined
			? {}
			: { commands, fallback: undefined }),
		words: (argv, _run, routed) => {
			views.push(routed);
			return argv;
		},
	});
	return {
		/** The views of one run of `argv`, on a terminal where `tty`. */
		seen: async (argv: readonly string[], tty = false) => {
			views.length = 0;
			await runCaptured(program.run, argv, opts, { tty });
			return [...views];
		},
	};
}

const word = (
	said: string,
	at: number,
	quoted = false,
): LandedWord => ({
	word: said,
	at,
	quoted,
});

describe('words is handed the routed view', () => {
	test('words is handed the routed view: the landed words, the lead and the options past a help lead', async () => {
		const [view] = await viewing().seen([
			'-q',
			'help',
			'spec',
			'--',
			'x@T1',
			'--dry-run',
		]);
		expect(view).toEqual({
			purpose: 'help',
			landed: [word('help', 1), word('spec', 2), word('x@T1', 4, true)],
			lead: 1,
			options: ['-q', '--dry-run'],
			screens: false,
		});
	});

	test("words is handed the routed view: the builder's leaf leads, and a run with neither has no lead", async () => {
		const fx = viewing();
		const [built] = await fx.seen(['i', 'spec']);
		expect(built).toMatchObject({
			purpose: 'builder',
			landed: [word('i', 0), word('spec', 1)],
			lead: 1,
		});
		const [ran] = await fx.seen(['spec', '--', '-x', 'show', '--json']);
		expect(ran).toMatchObject({
			purpose: 'run',
			landed: [word('spec', 0), word('-x', 2, true), word('show', 3)],
			lead: 0,
			options: ['--json'],
		});
		const [quoted] = await fx.seen(['--', 'help']);
		expect(quoted).toMatchObject({
			landed: [word('help', 1, true)],
			lead: 0,
		});
	});
});

describe('the routed view says whether a screen opens', () => {
	test('the routed view says whether a screen opens: on a terminal, with no --dry-run and no help asked', async () => {
		const fx = viewing();

		const screens = async (argv: readonly string[], tty: boolean) =>
			(await fx.seen(argv, tty)).map(view => view.screens);

		expect(await screens(['spec', 'x@T1'], true)).toEqual([true]);
		expect(await screens(['spec', 'x@T1'], false)).toEqual([false]);
		for (const argv of [
			['spec', 'x@T1', '--dry-run'],
			['spec', 'x@T1', '--help'],
			['help', 'spec', 'x@T1'],
			// Help asked past a `--` that quotes the operand.
			['spec', '--', '-x', '--help'],
			['spec', '--', '-x', '-h'],
		])
			expect(await screens(argv, true)).toEqual([false]);
	});

	test("the routed view says whether a screen opens: true for a leaf's run on a terminal too", async () => {
		const [view] = await viewing().seen(['spec', 'x@T1', 'show'], true);
		expect(view).toMatchObject({ purpose: 'run', screens: true });
	});
});

describe('the routed view leaves the completed word out', () => {
	test('the routed view leaves the completed word out: its landed words are those words is handed', async () => {
		const fx = viewing();
		expect(await fx.seen(['completion', 'bash', 'x@T1', 'sh'])).toEqual(
			[
				{
					purpose: 'complete',
					landed: [word('x@T1', 0)],
					lead: 0,
					options: [],
					screens: false,
				},
			],
		);
		const [helped] = await fx.seen([
			'completion',
			'bash',
			'help',
			'spec',
			'--',
			'x@T1',
			'',
		]);
		expect(helped).toMatchObject({
			purpose: 'complete',
			landed: [word('help', 0), word('spec', 1), word('x@T1', 3, true)],
			lead: 1,
		});
	});
});

/** `deploy apply [--env ENV]`. */
const deploy = () =>
	root.group({
		name: 'deploy',
		description: 'Deploy.',
		commands: [
			root.leaf({
				name: 'apply',
				description: 'Apply.',
				args: object({
					env: optional(option('--env', string({ metavar: 'ENV' }))),
				}),
				plan: () => ({ readOnly: true, run: () => 0 }),
			}),
		],
	});

describe("a routed leaf's options in the view", () => {
	test("a routed leaf's options in the view: only those known before the routes load", async () => {
		const argv = ['deploy', 'apply', '--env', 'staging'];
		const [inline] = await viewing([deploy()]).seen(argv);
		expect(inline).toMatchObject({
			landed: [word('deploy', 0), word('apply', 1)],
			options: ['--env', 'staging'],
		});
		const [routed] = await viewing([
			{
				name: 'deploy',
				description: 'Deploy.',
				group: {
					members: [{ name: 'apply', description: 'Apply.' }],
					whole: deploy,
				},
			},
		]).seen(argv);
		// The stand-in leaf declares no option, so `staging` lands.
		expect(routed).toMatchObject({
			landed: [word('deploy', 0), word('apply', 1), word('staging', 3)],
			options: ['--env'],
		});
	});
});
