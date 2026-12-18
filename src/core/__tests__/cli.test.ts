import { beforeEach, describe, expect, test } from 'bun:test';

import type { SourceContext } from '@optique/core/context';
import { Text, useInput } from 'ink';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { z } from 'zod';

import { string } from '../../args/index.ts';
import {
	assertAgentReady,
	drive,
	hermetic,
	open,
	runCaptured,
	shown,
} from '../../testing/index.ts';
import type { Exit } from '../../ui/screen.ts';
import { cli } from '../cli.ts';
import type { Types } from '../cli.ts';
import type {
	Action,
	CommandParser,
	Context,
	Member,
	Operand,
	Screen,
} from '../command.ts';
import { defineConfig, verbatim } from '../config.ts';
import { describeProgram } from '../help/describe.ts';
import type { Effects } from '../effects.ts';
import type {
	Fallback,
	RunProgramOptions,
	Session,
	SessionFactory,
} from '../spec.ts';
import type { Plan } from '../plan.ts';
import { commands } from '../commands.ts';
import type { ProgramRun } from '../run.ts';
import type { Equal } from './fixture.ts';

/** Holds only where `A` is `true`: tsc judges it, and no test runs it. */
type Expect<A extends true> = A;

/** `A` with no member readonly, as a spread of it is typed. */
type Spread<A> = { -readonly [P in keyof A]: A[P] };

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

// A kit with no type argument: `state` before the `session` whose run
// reads it.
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

/** The context the kit's session builds: cli-core's and its own fields. */
type KitContext = Spread<
	Context & { file: string; store: Store; session: number }
>;

type KitRecord = 'board' | 'log';

// The kit's types, judged by `bun run type-check` alone (AC4.1, AC4.2).
export type Inferred = [
	Expect<Equal<T['Context'], KitContext>>,
	Expect<Equal<T['Config'], typeof config.defaults>>,
	Expect<Equal<T['Record'], KitRecord>>,
	Expect<Equal<T['State'], Store>>,
	Expect<Equal<T['ProgramRun'], ProgramRun<Store>>>,
	Expect<Equal<T['Action'], Action<KitContext>>>,
	Expect<Equal<T['Plan'], Plan<KitContext>>>,
	Expect<
		Equal<T['CommandParser'], CommandParser<KitContext, KitRecord>>
	>,
	Expect<Equal<T['Member'], Member<KitContext, KitRecord>>>,
	Expect<Equal<T['Effects'], Effects<KitRecord>>>,
	Expect<Equal<T['Session'], Session<KitContext>>>,
	Expect<
		Equal<
			T['SessionFactory'],
			SessionFactory<KitContext, typeof config.defaults, Store>
		>
	>,
	Expect<
		Equal<
			T['RunProgramOptions'],
			RunProgramOptions<KitContext, typeof config.defaults, Store>
		>
	>,
	Expect<Equal<T['Screen'], Screen<KitContext, Store>>>,
	Expect<Equal<T['Fallback'], Fallback<KitContext, unknown, Store>>>,
	Expect<Equal<(typeof kit)['config'], typeof config>>,
];

/** The slot a kit's program and a kit's group take a screen in. */
type ProgramScreen = NonNullable<
	Parameters<typeof kit.program>[0]['screen']
>;

type GroupScreen = NonNullable<
	Parameters<typeof kit.group>[0]['screen']
>;

/** A state that reads more than the kit's. */
interface RicherStore extends Store {
	readonly more: number;
}

// A screen that names no state reads it as `unknown` (AC6.4).
export type Stateless = [
	Expect<Equal<Parameters<Screen<KitContext>>[2]['state'], unknown>>,
	Expect<Equal<Parameters<T['Screen']>[2]['state'], Store>>,
];

/**
 * A program's screen is checked against the program's context and
 * state, while a screen that names no state assigns as any program's
 * and as the kit's `Types['Screen']`, and the kit's assigns as a
 * group's.
 */
export const screens = (
	bare: Screen<KitContext>,
	typed: T['Screen'],
	richerContext: Screen<KitContext & { readonly extra: string }, Store>,
	richerState: Screen<KitContext, RicherStore>,
): readonly unknown[] => {
	const asProgram: ProgramScreen = bare;
	const asKit: T['Screen'] = bare;
	const asGroup: GroupScreen = typed;
	// @ts-expect-error a context richer than the program's
	const contextRefused: ProgramScreen = richerContext;
	// @ts-expect-error a state richer than the program's
	const stateRefused: ProgramScreen = richerState;
	return [asProgram, asKit, asGroup, contextRefused, stateRefused];
};

/**
 * A kit whose `state` reads no run, written after `session`: read
 * first whatever the order, so it infers.
 */
const sessionFirst = cli({
	config,
	session: ({ run }) => ({
		context: base => ({ ...base, store: run.state }),
	}),
	state: () => new Store('/'),
});

/** A kit with no records and no state. */
const bare = cli({
	config,
	session: () => ({ context: base => base }),
});

export type Defaulted = [
	Expect<Equal<Types<typeof sessionFirst>['State'], Store>>,
	Expect<Equal<Types<typeof sessionFirst>['Context']['store'], Store>>,
	Expect<Equal<Types<typeof bare>['Record'], string>>,
	Expect<Equal<Types<typeof bare>['State'], undefined>>,
	Expect<Equal<Types<typeof bare>['Context'], Context>>,
];

/**
 * `state` is written before `session`, always: a session that takes
 * its argument fixes the state as `undefined` as it is read, whether it
 * reads its run or not. NoInfer on its run changes nothing (tsc 5.9.3).
 */
export const outOfOrder = () => [
	cli({
		config,
		session: ({ run }) => ({
			context: base => ({ ...base, store: run.state }),
		}),
		// @ts-expect-error a session read first fixes the state as undefined
		state: run => new Store(run.cwd),
	}),
	cli({
		config,
		session: ({ config: read }) => ({
			context: base => ({ ...base, file: read().file }),
		}),
		// @ts-expect-error so does one that never reads its run
		state: run => new Store(run.cwd),
	}),
];

/**
 * A state other than `undefined` comes with its factory: a kit that
 * names one and builds none fails to type-check. `over()` answers the
 * builders and no program: `cli` alone defines one.
 */
export const unbuilt = () => [
	// @ts-expect-error a state named and never built
	cli<Types<typeof bare>['Config'], string, Store>({
		config,
		session: () => ({ context: base => base }),
	}),
	// @ts-expect-error over() builds no program
	commands(config).over().program,
];

interface ProbeProps {
	readonly label: string;
	readonly onKey: (key: string) => void;
}

/** A kit's own view: its label, and each key it reads handed on. */
function Probe({ label, onKey }: ProbeProps): ReactNode {
	useInput(input => onKey(input));
	return createElement(Text, null, label);
}

/** A kit that registers a view of its own. */
const viewed = cli({
	config,
	views: { probe: () => Promise.resolve(Probe) },
	session: () => ({ context: base => base }),
});

describe('cli infers the kit', () => {
	test('a planner reads the config through the context, with no type argument', async () => {
		const ran = await runCaptured(program.run, ['board', 'show'], {
			load,
		});
		expect(ran).toEqual({ code: 0, stdout: 'kit.toml\n', stderr: '' });
	});

	test("a kit's config is the definition it was given", () => {
		expect(kit.config).toBe(config);
	});

	test("a kit's session and state are the ones it was given, and a kit without a state holds none", () => {
		const state = () => 'held';

		const session: SessionFactory<Context, unknown, string> = () => ({
			context: base => base,
		});

		const stated = cli({ config, state, session });
		expect(stated.session).toBe(session);
		expect(stated.state).toBe(state);
		expect(
			cli({ config, session: () => ({ context: base => base }) }).state,
		).toBeUndefined();
		const typed: T['SessionFactory'] = kit.session;
		expect(typed).toBeFunction();
	});

	test('a kit presents a view it registered by its name', async () => {
		const { result, screen } = await drive(
			open((stdin, stdout) =>
				viewed.present({
					io: { stdin, stdout, stderr: stdout },
					refusal: 'needs a terminal',
					view: 'probe',
					props: (exit: Exit<string>) => ({
						label: 'probing the kit',
						onKey: key => exit.done(key),
					}),
				}),
			),
			[shown('probing the kit', 'y')],
		);
		expect(screen).toContain('probing the kit');
		expect(result).toBe('y');
	});
});

describe('Types names what the kit is built over', () => {
	test("a kit program's run is typed by its state", async () => {
		const states: Store[] = [];
		const opts: T['RunProgramOptions'] = {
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

describe('cli alone defines a program', () => {
	test('cli alone defines a program: over() answers the builders and present, and no program', () => {
		const built = commands(config).over();
		expect('program' in built).toBe(false);
		expect(built.leaf).toBeFunction();
		expect(built.present).toBeFunction();
	});
});

describe("a caller's session replaces the program's", () => {
	test("a caller's session replaces the program's: RunProgramOptions.session over a kit program's", async () => {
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
