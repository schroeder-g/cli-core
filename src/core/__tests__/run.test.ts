import {
	afterEach,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from 'bun:test';
import { join } from 'node:path';

import { argument } from '@optique/core/primitives';

import { object, string } from '../../args/index.ts';
import {
	hermetic,
	OFF_TERMINAL,
	runCaptured,
	terminalStreams,
} from '../../testing/index.ts';
import type { Run } from '../../testing/index.ts';
import type { Context, Operand, RunningProgram } from '../command.ts';
import { Refusal } from '../errors.ts';
import type { Fallback } from '../fallback.ts';
import { commands } from '../program.ts';
import type {
	DefinedProgram,
	ProgramSpec,
	RunProgramOptions,
} from '../program.ts';
import { STATE } from '../run.ts';
import type { ProgramRun, StateFactory } from '../run.ts';
import type { Streams } from '../streams.ts';
import type { Environment } from '../xdg.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

/**
 * The runs that reach every hook: a refusal the fallback explains, one
 * it refuses, a completion.
 */
const EVERY_HOOK = [
	['--json', 'closed'],
	['refusing'],
	['completion', 'zsh', 'alpha', ''],
];

/** A run's context: the run its session was handed, kept for its leaves. */
interface RunContext extends Context {
	readonly kept: ProgramRun<unknown>;
}

interface SpecContext extends RunContext {
	readonly spec: Operand<string>;
}

/**
 * A hook a program called: the run it was handed, what it was about,
 * and the state it read, where its program reads one.
 */
interface Seen {
	readonly hook: string;
	readonly run: ProgramRun<unknown>;
	readonly about?: string;
	readonly state?: unknown;
}

const seen: Seen[] = [];

/** Each context the session built: the colour cli-core gave it. */
const colours: Context['colour'][] = [];

beforeEach(() => {
	seen.length = 0;
	colours.length = 0;
});

/** Records each hook's call, reading the state where `reads`. */
const recorder =
	(reads: boolean) =>
	(hook: string, run: ProgramRun<unknown>, about?: string) => {
		seen.push({
			hook,
			run,
			about,
			...(reads ? { state: run.state } : {}),
		});
	};

/** A fallback over `spec` whose hooks record their run. */
const recording = <S>(
	reads: boolean,
): Fallback<SpecContext, string, S> => {
	const saw = recorder(reads);
	return {
		group: 'spec',
		lookup: (word, _ctx, _site, run) => {
			saw('lookup', run, word);
			if (word.startsWith('refusing'))
				throw new Refusal(`two specs match ${word}`);
			if (word === 'closed') return { unread: 'the server is closed' };
			return word === 'alpha' ? { words: ['alpha'] } : { none: true };
		},
		// A fallback written against the io it took before the run (AC1.3).
		explain: (note, io: Streams & { readonly env: Environment }) => {
			saw('explain', io as ProgramRun<unknown>);
			return `! ${note.word}`;
		},
		complete: (word, _around, run) => {
			saw('complete', run, word);
			return word === 'alpha' ? ['alpha'] : undefined;
		},
	};
};

const root = commands(config).over<RunContext>();
const specs = commands(config).over<SpecContext>();

/**
 * A program over `spec` whose run holds what `state` builds, attached
 * through `STATE` as cli-core's own definer attaches it.
 */
function stateful<C extends Context, S>(
	spec: ProgramSpec<C, FixtureConfig, S>,
	state?: StateFactory<S>,
): DefinedProgram<C, FixtureConfig, string, S> {
	const { program } = commands(config).over<C>();
	return program({ ...spec, [STATE]: state } as unknown as ProgramSpec<
		C,
		FixtureConfig
	>) as unknown as DefinedProgram<C, FixtureConfig, string, S>;
}

/** How a leaf ends: the code it answers, or what it throws. */
const ending = (how: string): number => {
	if (how === 'refuse') throw new Refusal('refused by the leaf');
	if (how === 'throw') throw new Error('the leaf broke');
	return Number(how);
};

/**
 * `fx spec SPEC show`, its screen at `spec SPEC`; `fx task TASK show`,
 * `show` its alone verb; `fx end HOW`, which reads the state and ends
 * as `HOW` says. Each hook, the session, the screen and each leaf
 * record the run they were handed, and the state where one is built;
 * `show` adds itself to a state that is a list.
 */
function hooked<S>(
	screen: (
		ctx: SpecContext,
		program: RunningProgram,
	) => Promise<number>,
	state?: StateFactory<S>,
	own: Partial<ProgramSpec<RunContext, FixtureConfig, S>> = {},
) {
	const saw = recorder(state !== undefined);
	const show = specs.leaf({
		name: 'show',
		description: 'Show it.',
		plan: () => ({
			readOnly: true,
			run: ctx => {
				saw('show', ctx.kept, ctx.spec.word);
				const { state } = ctx.kept;
				if (Array.isArray(state)) state.push(`show ${ctx.spec.word}`);
				ctx.out(`show ${ctx.spec.word}`);
				return 0;
			},
		}),
	});
	return stateful<RunContext, S>(
		{
			name: 'fx',
			globals: { json: true },
			commands: [
				root.operandGroup({
					name: 'spec',
					description: 'Read one spec.',
					operand: {
						metavar: 'SPEC',
						value: string({ metavar: 'SPEC' }),
					},
					commands: [show],
					over: (ctx, typed) => ({ ...ctx, spec: typed }),
					screen: (ctx, program) => {
						saw('screen', ctx.kept, ctx.spec.word);
						return screen(ctx, program);
					},
				}),
				root.operandGroup({
					name: 'task',
					description: 'Read one task.',
					operand: {
						metavar: 'TASK',
						value: string({ metavar: 'TASK' }),
					},
					commands: [show],
					over: (ctx, typed) => ({ ...ctx, spec: typed }),
					alone: 'show',
				}),
				root.leaf({
					name: 'end',
					description: 'End as HOW says.',
					args: object({
						how: argument(string({ metavar: 'HOW' })),
					}),
					plan: ({ how }) => ({
						readOnly: true,
						run: ctx => {
							void ctx.kept.state;
							return ending(how);
						},
					}),
				}),
			],
			refusal: (report, write, run) => {
				saw('refusal', run, report.message);
				write(`error: ${report.message}`);
			},
			refusalJson: (report, _thrown, run) => {
				saw('refusalJson', run, report.message);
				return { error: report.message };
			},
			fallback: recording<S>(state !== undefined),
			// The session reads no state: one is built only where a hook
			// or a leaf reads it.
			session: ({ run }) => {
				recorder(false)('session', run);
				return {
					context: base => {
						colours.push(base.colour);
						return { ...base, kept: run };
					},
				};
			},
			...own,
		},
		state,
	);
}

const noScreen = () => Promise.resolve(0);

const load = hermetic(config);

const offTerminal = () => terminalStreams({ piped: OFF_TERMINAL });

describe('each hook is handed its run', () => {
	const fx = hooked(noScreen);

	test('each hook is handed its run: the streams, env and cwd the caller passed, and the colour its context reports', async () => {
		for (const [at, argv] of EVERY_HOOK.entries()) {
			for (const tty of [false, true]) {
				seen.length = 0;
				colours.length = 0;
				const streams = terminalStreams(
					tty ? {} : { piped: OFF_TERMINAL },
				);
				const env = { FX_RUN: String(at) };
				const cwd = join('/tmp', `run-${at}`);
				await fx.run(argv, { ...streams, env, cwd, load });
				const [first] = seen;
				expect(first).toBeDefined();
				for (const { run } of seen) {
					expect(run).toBe(first?.run as ProgramRun<unknown>);
					expect(run.stdin).toBe(streams.stdin);
					expect(run.stdout).toBe(streams.stdout);
					expect(run.stderr).toBe(streams.stderr);
					expect(run.env).toBe(env);
					expect(run.cwd).toBe(cwd);
					expect(run.colour).toEqual({ out: tty, err: tty });
				}
				for (const colour of colours)
					expect(first?.run.colour).toEqual(colour);
			}
		}
	});

	test('each hook is handed its run: refusal, refusalJson, lookup, explain and complete each reached', async () => {
		for (const argv of EVERY_HOOK)
			await fx.run(argv, { ...offTerminal(), load });
		expect(new Set(seen.map(({ hook }) => hook))).toEqual(
			new Set([
				'session',
				'lookup',
				'refusalJson',
				'explain',
				'refusal',
				'complete',
			]),
		);
	});
});

describe('a run defaults to the process', () => {
	const fx = hooked(noScreen);
	let writes: { mockRestore(): void }[] = [];

	beforeEach(() => {
		writes = [process.stdout, process.stderr].map(stream =>
			spyOn(stream, 'write').mockImplementation(() => true),
		);
	});

	afterEach(() => {
		for (const write of writes) write.mockRestore();
	});

	test('a run defaults to the process: its streams, env and cwd', async () => {
		for (const argv of EVERY_HOOK) await fx.run(argv, { load });
		expect(new Set(seen.map(({ hook }) => hook)).size).toBe(6);
		for (const { run } of seen) {
			expect(run.stdin).toBe(process.stdin);
			expect(run.stdout).toBe(process.stdout);
			expect(run.stderr).toBe(process.stderr);
			expect(run.env).toBe(process.env);
			expect(run.cwd).toBe(process.cwd());
		}
	});
});

/** A state whose factory counts its calls and the runs it was given. */
const counted = () => {
	const built: Omit<ProgramRun, 'state'>[] = [];

	const factory: StateFactory<{ readonly id: number }> = run => {
		built.push(run);
		return { id: built.length };
	};

	return { built, factory };
};

describe('one state per outer run', () => {
	test('one state per outer run: its fallback, a screen and its program.run, and an alone verb share one run and one state', async () => {
		const { built, factory } = counted();
		const fx = hooked(
			(_ctx, program) => program.run(['task', 'T1']),
			factory,
		);
		const ran = await runCaptured(
			fx.run,
			['alpha'],
			{ load },
			{ tty: true },
		);
		expect(ran).toMatchObject({ code: 0, stdout: 'show T1\n' });
		expect(built).toHaveLength(1);
		// The outer run's lookup, the fallback's run's screen, and the alone
		// verb its program.run reached, each run's session beside them.
		expect(new Set(seen.map(({ hook }) => hook))).toEqual(
			new Set(['session', 'lookup', 'screen', 'show']),
		);
		const [first] = seen;
		expect(built[0]).toBe(first?.run as ProgramRun<unknown>);
		for (const { run } of seen)
			expect(run).toBe(first?.run as ProgramRun<unknown>);
		const states = seen.filter(entry => 'state' in entry);
		expect(states.map(({ hook }) => hook).toSorted()).toEqual([
			'lookup',
			'screen',
			'show',
		]);
		for (const { state } of states)
			expect(state).toBe(states[0]?.state);
		expect(states[0]?.state).toEqual({ id: 1 });
	});

	test("one state per outer run: an alone verb's run, off a terminal", async () => {
		const { built, factory } = counted();
		const fx = hooked(noScreen, factory);
		const ran = await runCaptured(fx.run, ['task', 'T2'], { load });
		expect(ran).toMatchObject({ code: 0, stdout: 'show T2\n' });
		expect(new Set(seen.map(({ hook }) => hook))).toEqual(
			new Set(['session', 'show']),
		);
		expect(built).toHaveLength(1);
		const [first] = seen;
		for (const { run } of seen)
			expect(run).toBe(first?.run as ProgramRun<unknown>);
		expect(seen.at(-1)?.state).toEqual({ id: 1 });
	});

	test('one state per outer run: no factory call where nothing reads the state', async () => {
		const { built, factory } = counted();
		const fx = hooked(noScreen, factory, {
			refusal: (report, write) => write(`error: ${report.message}`),
			fallback: undefined,
		});
		await runCaptured(fx.run, ['refusing'], { load });
		await runCaptured(fx.run, ['--help'], { load });
		await runCaptured(fx.run, ['completion', 'zsh', 'ta'], { load });
		expect(built).toHaveLength(0);
	});

	test('one state per outer run: a spread copy carries no state, and a read inside the factory throws, unmemoized', async () => {
		let calls = 0;
		const fx = hooked(noScreen, run => {
			calls++;
			const copy: object = { ...run };
			expect('state' in copy).toBe(false);
			if (calls === 1) void (run as ProgramRun<unknown>).state;
			return 'built';
		});
		const ran = await runCaptured(fx.run, ['end', '0'], { load });
		expect(ran.code).toBe(1);
		expect(ran.stderr).toContain('inside its own factory');
		const again = await runCaptured(fx.run, ['end', '0'], { load });
		expect(again.code).toBe(0);
		expect(calls).toBe(2);
	});
});

describe('concurrent runs keep their states apart', () => {
	test('concurrent runs keep their states apart: each hook reads its own call', async () => {
		// The second run starts while the first waits in its screen, and
		// ends before the first goes on: cli-core's logging is configured
		// per run, process-wide, so two runs never configure it at once.
		let second: Promise<Run> | undefined;

		let open = () => {};

		const opened = new Promise<void>(resolve => {
			open = resolve;
		});

		const started = (id: string) =>
			runCaptured(
				fx.run,
				['spec', id],
				{ load, env: { FX_RUN: id } },
				{ tty: true },
			);

		const fx = hooked<{ readonly id: string | undefined }>(
			async (ctx, program) => {
				if (ctx.spec.word === 'one') {
					second = started('two');
					await opened;
				}
				const code = await program.run([`refusing-${ctx.spec.word}`]);
				if (ctx.spec.word === 'two') open();
				return code;
			},
			run => ({ id: run.env.FX_RUN }),
		);
		const first = await started('one');
		const ended = [first, await (second as Promise<Run>)];
		for (const ran of ended) expect(ran.code).toBe(2);
		const about = seen.filter(({ about: word }) => word !== undefined);
		expect(about.map(({ hook }) => hook).toSorted()).toEqual([
			'lookup',
			'lookup',
			'refusal',
			'refusal',
			'screen',
			'screen',
		]);
		for (const { about: word, state } of about) {
			const { id } = state as { readonly id: string };
			expect(word?.endsWith(id)).toBe(true);
		}
	});
});

/** A state that records each disposal: how it was disposed. */
const disposable = (
	how: 'async' | 'sync',
	disposals: string[],
	breaks = false,
): StateFactory<object> => {
	const dispose = () => {
		disposals.push(how);
		if (breaks) throw new Error('the state would not close');
	};

	return () =>
		how === 'async'
			? { [Symbol.asyncDispose]: () => Promise.resolve().then(dispose) }
			: { [Symbol.dispose]: dispose };
};

describe('the state is disposed once', () => {
	test.each([
		['0', 0],
		['3', 3],
		['refuse', 2],
		['throw', 1],
	])(
		'the state is disposed once: a run ending %p exits %p, its state disposed before the run resolves',
		async (how, code) => {
			for (const kind of ['async', 'sync'] as const) {
				const disposals: string[] = [];
				const fx = hooked(noScreen, disposable(kind, disposals));
				const ran = fx.run(['end', how], { ...offTerminal(), load });
				expect(await ran).toBe(code);
				expect(disposals).toEqual([kind]);
			}
		},
	);

	test('the state is disposed once: a run that throws past its end disposes its state, then throws', async () => {
		const disposals: string[] = [];
		const fx = hooked(noScreen, disposable('async', disposals), {
			fallback: {
				...recording<object>(true),
				explain: () => {
					throw new Error('explain broke');
				},
			},
		});
		const ran = fx.run(['--json', 'closed'], {
			...offTerminal(),
			load,
		});
		await expect(ran).rejects.toThrow('explain broke');
		expect(disposals).toEqual(['async']);
	});

	test('the state is disposed once: a disposal that throws or rejects fails a run that exits 0, and leaves another its code', async () => {
		for (const kind of ['async', 'sync'] as const)
			for (const [how, code] of [
				['0', 1],
				['3', 3],
				['refuse', 2],
			] as const) {
				const disposals: string[] = [];
				const fx = hooked(noScreen, disposable(kind, disposals, true));
				const ran = await runCaptured(fx.run, ['end', how], { load });
				expect(ran.code).toBe(code);
				expect(ran.stderr).toContain('the state would not close');
				expect(ran.stdout).toBe('');
				expect(disposals).toEqual([kind]);
			}
	});

	test("the state is disposed once: a disposal that throws is written to its own run's stderr, past an outer run it started", async () => {
		const disposals: string[] = [];
		const other = hooked(noScreen);
		let inner: Run | undefined;
		const fx = hooked(
			async () => {
				inner = await runCaptured(other.run, ['end', '0'], { load });
				return 0;
			},
			disposable('sync', disposals, true),
		);
		const ran = await runCaptured(
			fx.run,
			['spec', 'x'],
			{ load },
			{ tty: true },
		);
		expect(ran.code).toBe(1);
		expect(ran.stderr).toContain('the state would not close');
		expect(inner).toEqual({ code: 0, stdout: '', stderr: '' });
		expect(disposals).toEqual(['sync']);
	});

	test("the state is disposed once: a screen's inner run shares the state, disposed once after the outer run", async () => {
		for (const kind of ['async', 'sync'] as const) {
			const disposals: string[] = [];
			const fx = hooked(
				async (_ctx, program) => {
					const code = await program.run(['task', 'T1']);
					disposals.push('inner ended');
					return code;
				},
				disposable(kind, disposals),
			);
			const ran = await runCaptured(
				fx.run,
				['spec', 'x'],
				{ load },
				{ tty: true },
			);
			expect(ran).toMatchObject({ code: 0, stdout: 'show T1\n' });
			expect(disposals).toEqual(['inner ended', kind]);
		}
	});

	test('the state is disposed once: a function state is disposed as an object is', async () => {
		const disposals: string[] = [];
		const fx = hooked(noScreen, () =>
			Object.assign(() => 0, {
				[Symbol.dispose]: () => {
					disposals.push('function');
				},
			}),
		);
		expect(await fx.run(['end', '0'], { ...offTerminal(), load })).toBe(
			0,
		);
		expect(disposals).toEqual(['function']);
	});

	test('the state is disposed once: a factory that returns a promise fails to type-check, so no state is a promise nothing disposes', () => {
		// @ts-expect-error A state's factory is synchronous.
		const factory: StateFactory<Promise<object>> = async () => ({});

		expect(factory).toBeFunction();
	});

	test('the state is disposed once: none built, none disposed', async () => {
		const disposals: string[] = [];
		const fx = hooked(noScreen, disposable('async', disposals), {
			fallback: undefined,
		});
		const ran = await runCaptured(fx.run, ['refusing'], { load });
		expect(ran.code).toBe(2);
		expect(disposals).toEqual([]);
	});
});

describe('a program keeps its run without an ambient store', () => {
	// The fallback and the screen's inner run each add to the run's state,
	// and the refusal the screen ends on prints it.
	const trailing = hooked<string[]>(
		async (ctx, program) => {
			await program.run(['spec', ctx.spec.word ?? '', 'show']);
			throw new Refusal('nothing left to open');
		},
		() => [],
		{
			fallback: {
				group: 'spec',
				lookup: (word, _ctx, _site, run) => {
					run.state.push(`fallback ${word}`);
					return { words: [word] };
				},
				explain: () => '',
			},
			refusal: ({ message }, write, run) =>
				write(`error: ${message} (${run.state.join(', ')})`),
		},
	);

	test('a program keeps its run without an ambient store: the refusal prints what its fallback and its screen run recorded', async () => {
		for (const word of ['alpha', 'beta']) {
			const ran = await runCaptured(
				trailing.run,
				[word],
				{ load },
				{ tty: true },
			);
			expect(ran).toMatchObject({ code: 2, stdout: `show ${word}\n` });
			expect(ran.stderr).toEndWith(
				`error: nothing left to open (fallback ${word}, show ${word})\n`,
			);
		}
	});
});

describe('the old forms still run', () => {
	const saw = recorder(true);

	const old = root.program({
		name: 'fx',
		commands: [
			root.leaf({
				name: 'end',
				description: 'End.',
				plan: () => ({
					readOnly: true,
					run: ctx => {
						saw('end', ctx.kept);
						throw new Refusal('refused by the leaf');
					},
				}),
			}),
		],
		refusal: (report, write, run) => {
			saw('refusal', run);
			write(`error: ${report.message}`);
		},
		session: ({ config: read, run }) => {
			saw('session', run);
			read();
			return { context: base => ({ ...base, kept: run }) };
		},
	});

	test('the old forms still run: over<C>() and ProgramSpec.session, each hook and the factory handed a run whose state is undefined', async () => {
		const ran = await runCaptured(old.run, ['end'], { load });
		expect(ran).toEqual({
			code: 2,
			stdout: '',
			stderr: 'error: refused by the leaf\n',
		});
		expect(seen.map(({ hook }) => hook)).toEqual([
			'session',
			'end',
			'refusal',
		]);
		for (const entry of seen) {
			expect(entry).toHaveProperty('state');
			expect(entry.state).toBeUndefined();
		}
	});

	test("the old forms still run: a caller's RunProgramOptions.session replaces the program's", async () => {
		const opts: RunProgramOptions<RunContext, FixtureConfig> = {
			load,
			session: ({ run }) => {
				saw('caller', run);
				return { context: base => ({ ...base, kept: run }) };
			},
		};
		const ran = await runCaptured(old.run, ['end'], opts);
		expect(ran.code).toBe(2);
		expect(seen.map(({ hook }) => hook)).toEqual([
			'caller',
			'end',
			'refusal',
		]);
	});
});
