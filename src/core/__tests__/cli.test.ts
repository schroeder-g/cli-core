import { beforeEach, describe, expect, test } from 'bun:test';

import type { SourceContext } from '@optique/core/context';
import { z } from 'zod';

import { string } from '../../args/index.ts';
import {
	assertAgentReady,
	hermetic,
	runCaptured,
} from '../../testing/index.ts';
import { cli } from '../cli.ts';
import type { Types } from '../cli.ts';
import type {
	Action,
	CommandParser,
	Context,
	Member,
	Operand,
} from '../command.ts';
import { defineConfig, verbatim } from '../config.ts';
import { describeProgram } from '../describe.ts';
import type { Effects } from '../effects.ts';
import type { Plan } from '../plan.ts';
import type { RunProgramOptions } from '../program.ts';
import type { ProgramRun } from '../run.ts';

/** Whether `A` and `B` are one type, as the compiler judges it. */
type Equal<A, B> =
	(<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2
		? true
		: false;

const config = defineConfig({
	name: 'kit',
	envPrefix: 'KIT_',
	schema: z
		.strictObject({ file: z.string().default('kit.toml') })
		.prefault({}),
	variables: {
		FILE: {
			path: ['file'],
			read: verbatim,
			description: 'The file it reads.',
		},
	},
});

const load = hermetic(config);

/** What one run holds: the directory it was started in. */
class Store {
	constructor(readonly cwd: string) {}
}

/** Each time a session's source context was asked for annotations. */
const annotated: string[] = [];

/** Each session the kit's factory built, by the outer run's cwd. */
const sessions: string[] = [];

/** Each context a leaf or a lookup planned over, by its session. */
const planned: [string, number][] = [];

beforeEach(() => {
	annotated.length = 0;
	sessions.length = 0;
	planned.length = 0;
});

const contexts: readonly SourceContext[] = [
	{
		id: Symbol('kit'),
		phase: 'single-pass',
		getAnnotations: () => {
			annotated.push('asked');
			return {};
		},
	},
];

// The kit as REQUIREMENTS.md writes it, with no type argument: `state`
// before the `session` whose run reads it.
const kit = cli({
	config,
	records: ['board', 'log'],
	state: run => new Store(run.cwd),
	session: ({ config, run }) => {
		sessions.push(run.cwd);
		const session = sessions.length;
		return {
			contexts,
			context: base => ({
				...base,
				file: config().file,
				store: run.state,
				session,
			}),
		};
	},
});

type T = Types<typeof kit>;

const show = kit.leaf({
	name: 'show',
	description: 'Show the file the config names.',
	effects: { reads: ['board'] },
	plan: (_value, ctx) => {
		const file: T['Config']['file'] = ctx.file;
		// @ts-expect-error `context` returns no `folder`
		void ctx.folder;
		return {
			readOnly: true,
			run: ({ out }) => {
				out(file);
				return 0;
			},
		};
	},
});

interface SpecContext extends Context {
	readonly session: number;
	readonly spec: Operand<string>;
}

// A leaf typed by the kit's types alone, entering every builder that
// holds one with no cast.
const note: T['CommandParser'] = kit.leaf({
	name: 'note',
	description: 'Note the session it planned in.',
	effects: { writes: kit.appends('log') },
	plan: (_value, ctx) => {
		planned.push(['note', ctx.session]);
		return { readOnly: true, run: () => 0 };
	},
});

const spec = kit.operandGroup({
	name: 'spec',
	description: 'Read one spec.',
	operand: {
		metavar: 'SPEC',
		value: string({ metavar: 'SPEC' }),
		description: 'The spec it reads.',
	},
	commands: [note],
	over: (ctx, typed): SpecContext & T['Context'] => ({
		...ctx,
		spec: typed,
	}),
});

const members: readonly T['Member'][] = [
	kit.group({
		name: 'board',
		description: 'Read the board.',
		commands: [show, note],
	}),
	spec,
	note,
];

const program = kit.program({
	name: 'kit',
	commands: members,
	fallback: {
		group: 'spec',
		lookup: (word, ctx) => {
			planned.push(['lookup', ctx.session]);
			return { words: [word] };
		},
		explain: note => `! ${note.word}`,
	},
});

describe('cli infers the kit', () => {
	test('a planner reads the config through the context, with no type argument', async () => {
		const ran = await runCaptured(program.run, ['board', 'show'], {
			load,
		});
		expect(ran).toEqual({ code: 0, stdout: 'kit.toml\n', stderr: '' });
	});

	test('a state written before the session infers; one that reads its run, written after, does not', () => {
		// The session's run fixes `S` as it is read: a state that reads
		// its own run is read after it, and its `S` is already undefined.
		// NoInfer on the session's run changes nothing (tsc 5.9.3).
		cli({
			config,
			session: ({ run }) => ({
				context: base => ({ ...base, store: run.state }),
			}),
			// @ts-expect-error a session written first fixes `S` as undefined
			state: run => new Store(run.cwd),
		});
		// A state that reads no run is read first, in either order.
		const sessionFirst = cli({
			config,
			session: ({ run }) => ({
				context: base => ({ ...base, store: run.state }),
			}),
			state: () => new Store('/'),
		});
		const inferred: [
			Equal<Types<typeof sessionFirst>['State'], Store>,
			Equal<Types<typeof sessionFirst>['Context']['store'], Store>,
			Equal<T['State'], Store>,
		] = [true, true, true];
		expect(inferred).toEqual([true, true, true]);
	});

	test('a kit with no records or state types them as commands() does', () => {
		const bare = cli({
			config,
			session: () => ({ context: base => base }),
		});
		const inferred: [
			Equal<Types<typeof bare>['Record'], string>,
			Equal<Types<typeof bare>['State'], undefined>,
			Equal<Types<typeof bare>['Context'], Context>,
		] = [true, true, true];
		expect(inferred).toEqual([true, true, true]);
	});
});

describe('Types names what the kit is built over', () => {
	type C = Parameters<typeof kit.notBuilt>[1];

	test('each member is the kit type or the cli-core generic over it', () => {
		const same: [
			Equal<T['Context'], C>,
			Equal<T['Context']['file'], string>,
			Equal<T['Context']['store'], Store>,
			Equal<T['Config'], typeof config.defaults>,
			Equal<T['Record'], 'board' | 'log'>,
			Equal<T['State'], Store>,
			Equal<T['ProgramRun'], ProgramRun<Store>>,
			Equal<T['Action'], Action<C>>,
			Equal<T['Plan'], Plan<C>>,
			Equal<T['CommandParser'], CommandParser<C, 'board' | 'log'>>,
			Equal<T['Member'], Member<C, 'board' | 'log'>>,
			Equal<T['Effects'], Effects<'board' | 'log'>>,
		] = [
			true,
			true,
			true,
			true,
			true,
			true,
			true,
			true,
			true,
			true,
			true,
			true,
		];
		expect(same.every(Boolean)).toBe(true);
	});

	test("a kit program's run is typed by its state", async () => {
		const states: Store[] = [];
		const opts: RunProgramOptions<
			T['Context'],
			T['Config'],
			T['State']
		> = {
			load,
			session: ({ run }) => ({
				context: base => {
					states.push(run.state);
					return {
						...base,
						file: 'from the caller',
						store: run.state,
						session: 0,
					};
				},
			}),
		};
		await runCaptured(program.run, ['board', 'show'], opts);
		expect(states).toHaveLength(1);
		expect(states[0]).toBeInstanceOf(Store);
	});

	test('a kit program with a state is described and checked for an agent', async () => {
		const described = await describeProgram(program);
		expect(described.records).toEqual(['board', 'log']);
		expect(described.name).toBe('kit');
		await assertAgentReady(program);
	});
});

describe('the kit holds a leaf to its records', () => {
	test('the kit holds a leaf to its records: one outside them fails to type-check and is refused as it is built', () => {
		expect(() =>
			kit.leaf({
				name: 'reap',
				description: 'Reads a record the kit does not keep.',
				// @ts-expect-error 'shed' is no record of the kit
				effects: { reads: ['shed'] },
				plan: () => ({ readOnly: true, run: () => 0 }),
			}),
		).toThrow(
			"reap declares the record shed, which is none of the program's: board, log",
		);
	});
});

describe('the kit builds the context per run', () => {
	test('the kit builds the context per run: a leaf plans over the context its run’s session built, its contexts registered', async () => {
		const ran = await runCaptured(
			program.run,
			['spec', 'alpha', 'note'],
			{ load, cwd: '/tmp/kit-one' },
		);
		expect(ran.code).toBe(0);
		expect(sessions).toEqual(['/tmp/kit-one']);
		expect(planned).toEqual([['note', 1]]);
		expect(annotated.length).toBeGreaterThan(0);
	});

	test('the kit builds the context per run: a fallback re-entry builds a second session, which its leaf plans over', async () => {
		const ran = await runCaptured(program.run, ['alpha', 'note'], {
			load,
			cwd: '/tmp/kit-two',
		});
		expect(ran.code).toBe(0);
		expect(sessions).toEqual(['/tmp/kit-two', '/tmp/kit-two']);
		expect(planned).toEqual([
			['lookup', 1],
			['note', 2],
		]);
	});

	test('the kit builds the context per run: no source context is registered under --help', async () => {
		const ran = await runCaptured(
			program.run,
			['spec', 'alpha', 'note', '--help'],
			{ load },
		);
		expect(ran.code).toBe(0);
		expect(annotated).toEqual([]);
		expect(planned).toEqual([]);
	});
});

describe('the old forms still run', () => {
	test("the old forms still run: a caller's RunProgramOptions.session replaces a kit program's", async () => {
		const ran = await runCaptured(program.run, ['board', 'show'], {
			load,
			session: () => ({
				context: base => ({
					...base,
					file: 'from the caller',
					store: new Store('/'),
					session: 0,
				}),
			}),
		});
		expect(ran).toEqual({
			code: 0,
			stdout: 'from the caller\n',
			stderr: '',
		});
		expect(sessions).toEqual([]);
		expect(annotated).toEqual([]);
	});
});
