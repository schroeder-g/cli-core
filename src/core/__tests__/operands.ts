import { object } from '@optique/core/constructs';
import { dependency } from '@optique/core/dependency';
import { optional } from '@optique/core/modifiers';
import type { Mode, Suggestion } from '@optique/core/parser';
import { argument, flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';
import type { ValueParser } from '@optique/core/valueparser';

import { choiceWord } from '../../args/offers.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import type { CapturedRunOptions, Run } from '../../testing/index.ts';
import type { Action, Context, Operand } from '../command.ts';
import { commands } from '../program.ts';
import type { RunProgramOptions } from '../program.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

export const SPECS = ['alpha', 'beta'] as const;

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
	parse: input => ({ success: true, value: read(input) }),
	format: value => value,
	*suggest(prefix): Iterable<Suggestion> {
		for (const text of words(prefix))
			if (text.startsWith(prefix)) yield { kind: 'literal', text };
	},
});

/** The spec's value, sync or async: a source the task derives from. */
const specValue = (mode: Mode) =>
	dependency(
		mode === 'sync'
			? wordsOf('SPEC', () => SPECS)
			: choiceWord(() => SPECS, { metavar: 'SPEC' }),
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

/**
 * `fx`: `spec [SPEC]`, an operand group over `show [ID]`, `status` and
 * `task [TASK]`, itself one over `claim --owner OWNER` and `log`, its
 * task derived from the spec typed before it; beside a plain group and
 * a leaf.
 */
export function operandProgram(mode: Mode = 'sync') {
	const root = commands(config).over();
	const specs = commands(config).over<SpecContext>();
	const tasks = commands(config).over<TaskContext>();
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
	});
	return root.program({
		name: 'fx',
		commands: [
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
						screen: ctx => {
							ctx.out('a screen of notes');
							return 0;
						},
					}),
				],
				over: (ctx, typed) => ({ ...ctx, spec: typed }),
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
		],
		session: () => ({
			context: base => ({ ...base, root: process.cwd() }),
		}),
	});
}

/** One run of `program` off a terminal, hermetic to the home's config. */
export const runOf =
	(program: ReturnType<typeof operandProgram>) =>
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
