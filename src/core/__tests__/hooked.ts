import { expect } from 'bun:test';

import { argument } from '@optique/core/primitives';

import { object, string } from '../../args/index.ts';
import { cli } from '../cli.ts';
import type {
	CommandParser,
	Context,
	Operand,
	RunningProgram,
} from '../command.ts';
import { Refusal } from '../errors.ts';
import type { Fallback } from '../fallback.ts';
import { commands } from '../program.ts';
import type { DefinedProgram, ProgramSpec } from '../program.ts';
import type { ProgramRun, StateFactory } from '../run.ts';
import type { Streams } from '../streams.ts';
import type { Environment } from '../xdg.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

/** A run's context: the run its session was handed, kept for its leaves. */
export interface RunContext extends Context {
	readonly kept: ProgramRun<unknown>;
}

export interface SpecContext extends RunContext {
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

/** Each hook's call, across every program `hooked` built. */
export const seen: Seen[] = [];

/** Each context the session built: the colour cli-core gave it. */
export const colours: Context['colour'][] = [];

/** Forgets what earlier runs recorded: each suite's `beforeEach`. */
export const forget = (): void => {
	seen.length = 0;
	colours.length = 0;
};

/** Records each hook's call, reading the state where `reads`. */
export const recorder =
	(reads: boolean) =>
	(hook: string, run: ProgramRun<unknown>, about?: string) => {
		seen.push({
			hook,
			run,
			about,
			...(reads ? { state: run.state } : {}),
		});
	};

/** Every run recorded, and each of `also`, is the first recorded. */
export const oneRun = (also: readonly ProgramRun<unknown>[] = []) => {
	const [first] = seen;
	expect(first).toBeDefined();
	for (const { run } of seen)
		expect(run).toBe(first?.run as ProgramRun);
	for (const run of also) expect(run).toBe(first?.run as ProgramRun);
};

/** A fallback over `spec` whose hooks record their run. */
export const recording = <S>(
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

/** The builders over the run's context. */
export const root = commands(config).over<RunContext>();

const specs = commands(config).over<SpecContext>();

/** How a leaf ends: the code it answers, or what it throws. */
const ending = (how: string): number => {
	if (how === 'refuse') throw new Refusal('refused by the leaf');
	if (how === 'throw') throw new Error('the leaf broke');
	return Number(how);
};

/**
 * `show`, which records its run and the state where `reads`, adds
 * itself to a state that is a list, and writes `show <operand>`.
 */
const showing = (reads: boolean) => {
	const saw = recorder(reads);
	return specs.leaf({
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
};

/** `task TASK show`, `show` its alone verb. */
export const taskGroup = (reads = false): CommandParser<RunContext> =>
	root.operandGroup({
		name: 'task',
		description: 'Read one task.',
		operand: {
			metavar: 'TASK',
			value: string({ metavar: 'TASK' }),
		},
		commands: [showing(reads)],
		over: (ctx, typed) => ({ ...ctx, spec: typed }),
		alone: 'show',
	});

/** What `hooked` takes beside its screen and state: the spec's own. */
type Own<S> = Partial<
	Omit<ProgramSpec<RunContext, FixtureConfig, S>, 'session'>
>;

/** What a screen of `spec SPEC` does once it records its run. */
type Opening = (
	ctx: SpecContext,
	program: RunningProgram,
) => Promise<number>;

/**
 * `fx spec SPEC show`, its screen at `spec SPEC`; `fx task TASK show`,
 * `show` its alone verb; `fx end HOW`, which reads the state and ends
 * as `HOW` says. Each hook, the session, the screen and each leaf
 * record the run they were handed, and the state where one is built;
 * `show` adds itself to a state that is a list. `own` replaces any of
 * the spec, its commands among them; the session is always the one
 * that records its run.
 */
export function hooked(
	screen: Opening,
	state?: undefined,
	own?: Own<unknown>,
): DefinedProgram<RunContext, FixtureConfig>;

export function hooked<S>(
	screen: Opening,
	state: StateFactory<S>,
	own?: Own<S>,
): DefinedProgram<RunContext, FixtureConfig, string, S>;

export function hooked(
	screen: Opening,
	state?: StateFactory<unknown>,
	own: Own<unknown> = {},
): DefinedProgram<RunContext, FixtureConfig, string, unknown> {
	const reads = state !== undefined;
	const saw = recorder(reads);
	const kit = cli({
		config,
		state,
		// The session reads no state: one is built only where a hook or a
		// leaf reads it.
		session: ({ run }) => {
			recorder(false)('session', run);
			return {
				context: (base): RunContext => {
					colours.push(base.colour);
					return { ...base, kept: run };
				},
			};
		},
	});
	return kit.program({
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
				commands: [showing(reads)],
				over: (ctx, typed) => ({ ...ctx, spec: typed }),
				screen: (ctx, program) => {
					saw('screen', ctx.kept, ctx.spec.word);
					return screen(ctx, program);
				},
			}),
			taskGroup(reads),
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
		fallback: recording(reads),
		...own,
	});
}
