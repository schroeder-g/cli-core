import { object } from '@optique/core/constructs';
import { dependency } from '@optique/core/dependency';
import { optional } from '@optique/core/modifiers';
import type { Mode, Suggestion } from '@optique/core/parser';
import { argument, flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';
import type { ValueParser } from '@optique/core/valueparser';

import { overriding } from '../../args/copy.ts';
import { choiceWord } from '../../args/offers.ts';
import { recording } from '../../routes/__tests__/kit.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import type { CapturedRunOptions, Run } from '../../testing/index.ts';
import {
	declaredDescription,
	declaredOf,
	scopeOf,
} from '../tree/builders.ts';
import { nameOf } from '../command.ts';
import type {
	Action,
	CommandParser,
	Context,
	Operand,
	Route,
	RunningProgram,
} from '../command.ts';
import { programs } from './programs.ts';
import type { DefinedProgram, RunProgramOptions } from '../program.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

export const SPECS = ['alpha', 'beta'] as const;

/** Every operand word a value parsed, in order, for a test to clear. */
export const parsed: string[] = [];

export interface SpecContext extends Context {
	readonly spec: Operand<string>;
}

export interface TaskContext extends SpecContext {
	readonly task: Operand<string>;
}

/** A sync value of any word, completing `words` that start as typed. */
const wordsOf = (
	metavar: 'SPEC' | 'TASK',
	words: (prefix: string) => readonly string[],
	read: (input: string) => string = input => input,
): ValueParser<'sync', string> => ({
	mode: 'sync',
	metavar,
	placeholder: '',
	parse: input => {
		parsed.push(input);
		return { success: true, value: read(input) };
	},
	format: value => value,
	*suggest(prefix): Iterable<Suggestion> {
		for (const text of words(prefix))
			if (text.startsWith(prefix)) yield { kind: 'literal', text };
	},
});

/**
 * An async value offering `SPECS` and the run's `FX_SPEC`, recording
 * each word it parses.
 */
const asyncSpec = () => {
	const value = choiceWord(
		(_, { env }) => [
			...SPECS,
			...(env.FX_SPEC === undefined ? [] : [env.FX_SPEC]),
		],
		{ metavar: 'SPEC' },
	);
	return overriding(value, {
		parse: input => {
			parsed.push(input);
			return value.parse(input);
		},
	});
};

/** The spec's value, sync or async: a source the task derives from. */
const specValue = (mode: Mode) =>
	dependency(
		mode === 'sync' ? wordsOf('SPEC', () => SPECS) : asyncSpec(),
	);

/** What a verb's run saw: its run's context's operands and its own. */
const seen = (
	own: Record<string, unknown> = {},
): Action<TaskContext> => ({
	readOnly: true,
	run: ctx => {
		ctx.out(JSON.stringify({ spec: ctx.spec, task: ctx.task, ...own }));
		return 0;
	},
});

/** A screen that writes what it opened over: its context's operands. */
const screenOf =
	(screen: string) =>
	(ctx: TaskContext, program: RunningProgram): number => {
		ctx.out(
			JSON.stringify({
				screen,
				spec: ctx.spec,
				task: ctx.task,
				at: program.at,
				argv: program.argv(['x']),
			}),
		);
		return 0;
	};

/**
 * `fx` and its commands: `spec [SPEC]` over `show`, `status`, `notes`
 * and `task [TASK] (claim | log)`, its task derived from the spec and
 * spared by `log`; and
 * `dev` and `doctor`, which cross no operand.
 */
export function operandProgram(mode: Mode = 'sync') {
	const root = programs(config).over();
	const specs = programs(config).over<SpecContext>();
	const tasks = programs(config).over<TaskContext>();
	const spec = specValue(mode);
	const task = specs.operandGroup({
		name: 'task',
		description: 'Work on one task.',
		operand: {
			metavar: 'TASK',
			value: spec.deriveSync({
				metavar: 'TASK',
				defaultValue: () => 'default',
				factory: scope =>
					wordsOf(
						'TASK',
						() => [`${scope}-T01`],
						input => `${scope}:${input}`,
					),
			}),
			description: 'The task.',
			spareFor: ['log'],
		},
		commands: [
			tasks.leaf({
				name: 'claim',
				description: 'Claim it.',
				args: object({
					owner: option('--owner', string({ metavar: 'OWNER' })),
				}),
				plan: ({ owner }) => seen({ owner }),
			}),
			tasks.leaf({
				name: 'log',
				description: 'Log on it.',
				plan: () => seen(),
			}),
		],
		over: (ctx, typed) => ({ ...ctx, task: typed }),
		screen: screenOf('task'),
	});
	const members = [
		root.operandGroup({
			name: 'spec',
			description: 'Read one spec.',
			operand: {
				metavar: 'SPEC',
				value: spec,
				description: 'The spec.',
			},
			commands: [
				specs.leaf({
					name: 'show',
					description: 'Show it.',
					args: object({
						id: optional(argument(string({ metavar: 'ID' }))),
					}),
					plan: ({ id }) =>
						seen({ id }) as unknown as Action<SpecContext>,
				}),
				specs.leaf({
					name: 'status',
					description: 'Its status.',
					plan: () => seen() as unknown as Action<SpecContext>,
				}),
				task,
				specs.group({
					name: 'notes',
					description: 'Its notes.',
					commands: [
						specs.leaf({
							name: 'add',
							description: 'Add one.',
							plan: () => ({ steps: [] }),
						}),
					],
					screen: (ctx, program) =>
						screenOf('notes')(ctx as TaskContext, program),
				}),
			],
			over: (ctx, typed) => ({ ...ctx, spec: typed }),
			alone: 'show',
			screen: (ctx, program) =>
				screenOf('spec')(ctx as TaskContext, program),
		}),
		root.group({
			name: 'dev',
			description: 'Run it here.',
			commands: [
				root.leaf({
					name: 'start',
					description: 'Start it.',
					args: object({ fresh: flag('--fresh') }),
					plan: () => ({ steps: [] }),
				}),
				root.leaf({
					name: 'stop',
					description: 'Stop it.',
					plan: () => ({ steps: [] }),
				}),
			],
		}),
		root.leaf({
			name: 'doctor',
			description: 'Check it.',
			plan: () => ({ steps: [] }),
		}),
	];
	return Object.assign(
		root.program({
			name: 'fx',
			commands: members,
			session: () => ({
				context: base => ({ ...base, root: process.cwd() }),
			}),
		}),
		{ commands: members },
	);
}

/** One run of `program` off a terminal, hermetic to the home's config. */
export const runOf =
	(program: Pick<DefinedProgram<Context, FixtureConfig>, 'run'>) =>
	(
		argv: readonly string[],
		opts: RunProgramOptions<Context, FixtureConfig> = {},
		capturing?: CapturedRunOptions,
	): Promise<Run> =>
		runCaptured(
			program.run,
			argv,
			{ load: hermetic(config), ...opts },
			capturing,
		);

/**
 * The route of `parser`, each loader recording its words: a leaf by
 * itself, a group by its whole and, reading an operand, by its scope.
 */
export function routeOf<C extends Context>(
	parser: CommandParser<C>,
	above: readonly string[] = [],
): Route<C> {
	const name = nameOf(parser);
	const words = [...above, name].join(' ');
	const base = { name, description: declaredDescription(parser) ?? '' };
	const declared = declaredOf(parser);
	if (declared === undefined)
		return { ...base, load: recording(words, () => parser) };
	const spec = scopeOf(parser)?.spec;
	return {
		...base,
		group: {
			...(declared.operand === undefined
				? {}
				: { operand: declared.operand }),
			...(spec === undefined
				? {}
				: { scope: recording(`${words} scope`, () => spec) }),
			whole: recording(words, () => parser),
			members: (declared.members as CommandParser<C>[]).map(member =>
				routeOf(member, [...above, name]),
			),
		},
	};
}
