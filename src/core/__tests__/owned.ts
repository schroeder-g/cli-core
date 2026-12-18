import { object } from '@optique/core/constructs';
import { multiple, optional } from '@optique/core/modifiers';
import { argument, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import { cli, doc, Refusal } from '../../index.ts';
import type {
	Context,
	Fallback,
	Operand,
	OperandSite,
	Resolution,
	Routed,
} from '../../index.ts';
import { config } from './picking.ts';
import { programs } from './programs.ts';

/** The specs a first word may name. */
const SPECS = new Set(['alpha', 'beta']);

/** The variable a spec is inferred from where none is typed. */
export const HERE = 'HERE_SPEC';

/** What one outer run is answered, each queue in the order it asks. */
export interface Answers {
	/** Each pick's words. */
	readonly picks?: readonly (readonly string[])[];
	/** Each request the root screen makes. */
	readonly requests?: readonly (readonly string[])[];
}

/**
 * A stand-in for the terminal: the answers a picker and the root
 * screen read, held by the outer run, so a screen's request reads the
 * answers its screen left.
 */
class Desk {
	readonly #picks: (readonly string[])[];
	readonly #requests: (readonly string[])[];

	constructor({ picks = [], requests = [] }: Answers) {
		this.#picks = [...picks];
		this.#requests = [...requests];
	}

	/** The next pick's words; none once the answers run out. */
	pick(): readonly string[] | undefined {
		return this.#picks.shift();
	}

	/** The next request's words; none once the screen is done. */
	request(): readonly string[] | undefined {
		return this.#requests.shift();
	}
}

/**
 * The context the session builds: the base, the run's desk, and the
 * lines this session announced, kept in its closure.
 */
interface Desked extends Context {
	readonly desk: Desk;
	readonly announced: Set<string>;
}

/** A verb's context under `spec`, its operand beside the run's. */
interface Specced extends Desked {
	readonly spec: Operand<string>;
}

/** A verb's context under `spec <SPEC> task`, both operands. */
interface Tasked extends Specced {
	readonly task: Operand<string>;
}

/** The shorthand split at its `@`. */
interface Split {
	readonly spec: string;
	readonly task: string;
}

/** `<id>@<sub>` split at its `@`; none for any other word. */
function shorthand(word: string): Split | undefined {
	const at = word.indexOf('@');
	return at > 0 && at < word.length - 1
		? { spec: word.slice(0, at), task: word.slice(at + 1) }
		: undefined;
}

/**
 * Whether the shorthand's task is shown, `show <sub>`, rather than
 * opened, `task <sub>`: a `show` followed it, or it ends a run that
 * opens no screen.
 */
const showsTask = (
	shown: boolean,
	{
		purpose,
		screens,
	}:
		| Pick<Routed, 'purpose' | 'screens'>
		| Pick<OperandSite, 'purpose' | 'screens'>,
	last: boolean,
) => shown || (purpose === 'run' && last && !screens);

/** The words after `spec` that the shorthand stands for. */
const longForm = ({ spec, task }: Split, shows: boolean) => [
	spec,
	shows ? 'show' : 'task',
	task,
];

/**
 * The `words` hook: `spec <id>@<sub> [show]` written as its long form,
 * read from what routing landed past its lead, so a global, a valued
 * one included, and a `help` ahead of it need no reading of their own.
 */
function rewritten(
	argv: readonly string[],
	routed: Routed,
): readonly string[] {
	const [group, word, next] = routed.landed.slice(routed.lead);
	const split = word && shorthand(word.word);
	if (group?.word !== 'spec' || group.quoted || !word || !split)
		return argv;
	const shown = next?.word === 'show' && !next.quoted;
	return [
		...argv.slice(0, word.at),
		...longForm(split, showsTask(shown, routed, !next)),
		...argv.slice(shown ? next.at + 1 : word.at + 1),
	];
}

/**
 * A first word naming no command, read as `spec`'s operand: a known
 * spec as it is, `<id>@<sub>` as its long form, a following `show`
 * consumed through `consumesNext` in place of a search of the words.
 */
const fallback: Fallback<Desked, never, Desk> = {
	group: 'spec',
	lookup: (word, _ctx, site) => {
		const split = shorthand(word);
		if (!split)
			return SPECS.has(word) ? { words: [word] } : { none: true };
		const shown = site.next === 'show';
		return {
			words: longForm(split, showsTask(shown, site, !site.next)),
			consumesNext: shown,
		};
	},
	explain: ({ word }) => `${word} is no spec`,
	complete: (word, _around, _run, next) => {
		const split = shorthand(word);
		const shown = next === 'show';
		return (
			split && { words: longForm(split, shown), consumesNext: shown }
		);
	},
};

/** `words` as a splice takes them: behind a `--` where one is an option. */
const spliceable = (words: readonly string[]) =>
	words.some(word => word.startsWith('-')) ? ['--', ...words] : words;

/** The next pick's words; a run with none left refuses. */
function picked(ctx: Desked, what: string): readonly string[] {
	const words = ctx.desk.pick();
	if (!words?.length) throw new Refusal(`which ${what}: none picked`);
	return words;
}

/** `line` on stderr, once per session. */
function announce(ctx: Desked, line: string) {
	if (ctx.announced.has(line)) return;
	ctx.announced.add(line);
	ctx.err(line);
}

/**
 * The spec the verb runs over: the operand's word as the invocation
 * reads it now, which is the memo once a spec is spliced in; else the
 * one `HERE_SPEC` names, spliced with no completed line and announced;
 * else a pick, spliced at the operand's `at`, its line due.
 */
function specOf(ctx: Specced): string {
	const [operand] = ctx.invocation.operands;
	if (!operand) throw new Error('no spec operand placed');
	if (operand.word !== undefined) return operand.word;
	const inferred = ctx.env[HERE];
	const [spec = ''] = inferred ? [inferred] : picked(ctx, 'spec');
	ctx.invocation.splice(operand.at, spliceable([spec]), !inferred);
	if (inferred) announce(ctx, `spec: ${spec}, from ${HERE}`);
	return spec;
}

/**
 * What `task`, the one verb the operand does not spare, is resolved:
 * the spec `HERE_SPEC` infers, announced; none cancels the run.
 */
async function inferredSpec(
	ctx: Desked,
): Promise<Resolution | undefined> {
	const inferred = ctx.env[HERE];
	if (!inferred) return undefined;
	announce(ctx, `spec: ${inferred}, from ${HERE}`);
	return { word: inferred, completes: false };
}

/** A notice the run writes to stderr unless `-q` set its level. */
const notice = (ctx: Context, line: string) => {
	if (ctx.level !== 'error') ctx.err(line);
};

const specVerbs = programs(config).over<Specced>();

const taskVerbs = programs(config).over<Tasked>();

/**
 * `show [TASK] [--full]`, spared its operand: its planner reads the
 * spec, picking or inferring one where none is typed, and its action
 * reads it again; `--full` adds the config file the run names.
 */
const show = specVerbs.leaf({
	name: 'show',
	description: 'Show a spec or a task.',
	args: object({
		task: optional(
			argument(string({ metavar: 'TASK' }), {
				description: doc('The task to show.'),
			}),
		),
		full: option('--full', { description: doc('Show it whole.') }),
	}),
	plan: ({ task, full }, planned) => {
		notice(planned, `reading ${specOf(planned)}`);
		return {
			readOnly: true,
			run: ctx => {
				ctx.out(['show', specOf(ctx), task].filter(Boolean).join(' '));
				if (full) ctx.out(`config ${ctx.configFile}`);
				return 0;
			},
		};
	},
});

/**
 * `exec [SELECTOR...]`, spared its operand: its planner reads the
 * spec, and its action picks the selection where none is typed and
 * splices it after every word, as spectral's `exec` does, then writes
 * its first line.
 */
const exec = specVerbs.leaf({
	name: 'exec',
	description: 'Run a spec.',
	args: object({
		selectors: multiple(argument(string({ metavar: 'SELECTOR' }))),
	}),
	plan: ({ selectors }, planned) => {
		specOf(planned);
		return {
			describe: () => [],
			run: ctx => {
				let chosen = selectors;
				if (!chosen.length) {
					chosen = picked(ctx, 'selection');
					ctx.invocation.splice(
						ctx.invocation.words.length,
						spliceable(chosen),
						true,
					);
				}
				notice(ctx, `starting ${specOf(ctx)}`);
				ctx.out(`ran ${specOf(ctx)} ${chosen.join(' ')}`);
				return 0;
			},
		};
	},
});

/** `task [TASK]`, opened on a terminal, else its `show` runs. */
const task = specVerbs.operandGroup({
	name: 'task',
	description: 'Read one task.',
	operand: {
		metavar: 'TASK',
		value: string({ metavar: 'TASK' }),
		description: 'The task to read.',
	},
	commands: [
		taskVerbs.leaf({
			name: 'show',
			description: 'Show the task.',
			plan: () => ({
				readOnly: true,
				run: ctx => {
					ctx.out(`task ${ctx.spec.word} ${ctx.task.word}`);
					return 0;
				},
			}),
		}),
	],
	over: (ctx, typed): Tasked => ({ ...ctx, task: typed }),
	screen: ctx => {
		ctx.out(`task ${ctx.spec.word} ${ctx.task.word} on a screen`);
		return 0;
	},
	alone: 'show',
});

/**
 * `nt`: `spec [SPEC]` over `show`, `exec` and `task [TASK]`, its verbs
 * spared its operand; a `words` shorthand, a fallback to `spec`, and a
 * root screen running each request its desk answers. Nothing here
 * reads the argv beside cli-core: positions come from
 * `ctx.invocation`, the shorthand's view from `words`' third argument,
 * the next word and whether a screen opens from the lookup's site, the
 * level and the config file from the base context, and the run from
 * the screen's third argument.
 */
export function owned(answers: Answers = {}) {
	const kit = cli({
		config,
		state: () => new Desk(answers),
		session: ({ run }) => {
			const announced = new Set<string>();
			return {
				context: (base): Desked => ({
					...base,
					desk: run.state,
					announced,
				}),
			};
		},
	});
	return kit.program({
		name: 'nt',
		commands: [
			kit.operandGroup({
				name: 'spec',
				description: 'Read one spec.',
				operand: {
					metavar: 'SPEC',
					value: string({ metavar: 'SPEC' }),
					spareFor: ['show', 'exec'],
					resolve: inferredSpec,
				},
				commands: [show, exec, task],
				over: (ctx, spec): Specced => ({ ...ctx, spec }),
			}),
		],
		words: (argv, _run, routed) => rewritten(argv, routed),
		fallback,
		screen: async (_ctx, program, run) => {
			let code = 0;
			for (
				let words = run.state.request();
				words;
				words = run.state.request()
			)
				code = await program.run(words);
			return code;
		},
	});
}
