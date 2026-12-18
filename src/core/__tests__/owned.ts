import { object } from '@optique/core/constructs';
import { multiple, optional } from '@optique/core/modifiers';
import { argument, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import { cli } from '../cli.ts';
import { doc } from '../command.ts';
import type { Context, Operand } from '../command.ts';
import type { Fallback } from '../fallback.ts';
import type { Routed } from '../routed.ts';
import { config } from './picking.ts';
import { programs } from './programs.ts';

/** The specs a first word may name. */
const SPECS = new Set(['alpha', 'beta']);

/**
 * What a run is answered when it picks, in the order it asks: a
 * stand-in for the terminal a picker draws on, held by the outer run,
 * so a screen's request reads the answers its screen left.
 */
class Picker {
	readonly #answers: (readonly string[])[];

	constructor(answers: readonly (readonly string[])[]) {
		this.#answers = [...answers];
	}

	/** The next answer; a run that asks past the last picks nothing. */
	next(): readonly string[] {
		return this.#answers.shift() ?? [];
	}
}

/** The context the session builds: the base, and the run's picker. */
interface Picking extends Context {
	readonly picker: Picker;
}

/** A verb's context under `spec`, its operand beside the run's. */
interface Specced extends Picking {
	readonly spec: Operand<string>;
}

/** `<id>@<sub>` split at its `@`; none for any other word. */
function shorthand(
	word: string,
): { readonly spec: string; readonly task: string } | undefined {
	const at = word.indexOf('@');
	return at > 0 && at < word.length - 1
		? { spec: word.slice(0, at), task: word.slice(at + 1) }
		: undefined;
}

/** The words after `spec` that `<id>@<sub>` stands for. */
const longForm = ({
	spec,
	task,
}: NonNullable<ReturnType<typeof shorthand>>) => [spec, 'show', task];

/**
 * The `words` hook: `spec <id>@<sub> [show]` written as `spec <id> show
 * <sub>`, read from what routing landed past its lead, so a global
 * before it and a `help` ahead of it need no reading of their own.
 */
function rewritten(
	argv: readonly string[],
	{ landed, lead }: Pick<Routed, 'landed' | 'lead'>,
): readonly string[] {
	const [group, word, next] = landed.slice(lead);
	const split = word === undefined ? undefined : shorthand(word.word);
	if (
		group?.word !== 'spec'
		|| group.quoted
		|| word === undefined
		|| split === undefined
	)
		return argv;
	const shown =
		next !== undefined && next.word === 'show' && !next.quoted;
	const from = word.quoted ? word.at - 1 : word.at;
	return [
		...argv.slice(0, from),
		...longForm(split),
		...argv.slice(shown ? next.at + 1 : word.at + 1),
	];
}

/** Its long form, the `show` after it consumed where one follows. */
const looked = (
	split: NonNullable<ReturnType<typeof shorthand>>,
	next: string | undefined,
) => ({
	words: longForm(split),
	consumesNext: next === 'show',
});

/**
 * A first word naming no command, read as `spec`'s operand: a known
 * spec as it is, `<id>@<sub>` as its long form, the following `show`
 * consumed through `consumesNext` in place of a search of the words.
 */
const fallback: Fallback<Picking, never, Picker> = {
	group: 'spec',
	lookup: (word, _ctx, { next }) => {
		const split = shorthand(word);
		if (split !== undefined) return looked(split, next);
		return SPECS.has(word) ? { words: [word] } : { none: true };
	},
	explain: ({ word }) => `${word} is no spec`,
	complete: (word, _around, _run, next) => {
		const split = shorthand(word);
		return split === undefined ? undefined : looked(split, next);
	},
};

const { leaf } = programs(config).over<Specced>();

/**
 * The spec the verb runs over: the operand's word as the invocation
 * reads it now, else one the picker answers, spliced at the operand's
 * `at`, so a later read finds it there with no memo of its own.
 */
function specOf(ctx: Specced): string {
	const [operand] = ctx.invocation.operands;
	if (operand === undefined) throw new Error('no spec operand placed');
	if (operand.word !== undefined) return operand.word;
	const [picked = ''] = ctx.picker.next();
	ctx.invocation.splice(operand.at, [picked], true);
	return picked;
}

/** A notice the run writes to stderr unless `-q` set its level. */
const notice = (ctx: Context, line: string) => {
	if (ctx.level !== 'error') ctx.err(line);
};

/**
 * `show [TASK]`, spared its operand: its planner picks the spec where
 * none is typed, before its action's first line.
 */
const show = leaf({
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
	plan: ({ task }, planned) => {
		const spec = specOf(planned);
		return {
			readOnly: true,
			run: ctx => {
				notice(ctx, `reading ${spec}`);
				ctx.out(
					task === undefined ? `spec ${spec}` : `task ${spec} ${task}`,
				);
				return 0;
			},
		};
	},
});

/**
 * `exec [SELECTOR...]`: its action picks the selection where none is
 * typed and splices it after every word, as spectral's `exec` does,
 * then writes its first line.
 */
const exec = leaf({
	name: 'exec',
	description: 'Run a spec.',
	args: object({
		selectors: multiple(argument(string({ metavar: 'SELECTOR' }))),
	}),
	plan: ({ selectors }) => ({
		describe: () => [],
		run: ctx => {
			const spec = specOf(ctx);
			let chosen = selectors;
			if (chosen.length === 0) {
				chosen = ctx.picker.next();
				ctx.invocation.splice(
					ctx.invocation.words.length,
					chosen,
					true,
				);
			}
			notice(ctx, `starting ${spec}`);
			ctx.out(`ran ${spec} ${chosen.join(' ')}`);
			return 0;
		},
	}),
});

/**
 * `nt`: `spec [SPEC]` over `show` and `exec`, each spared its operand;
 * a `words` shorthand, a fallback to `spec`, and a root screen running
 * the request its picker answers. `answers` are what each pick of one
 * outer run is answered, in order. Nothing here reads the argv beside
 * cli-core: positions come from `ctx.invocation`, the shorthand's view
 * from `words`' third argument, the next word from `consumesNext`, the
 * level from the base context, and the run from the screen's third
 * argument.
 */
export function owned(answers: readonly (readonly string[])[] = []) {
	const kit = cli({
		config,
		state: () => new Picker(answers),
		session: ({ run }) => ({
			context: (base): Picking => ({ ...base, picker: run.state }),
		}),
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
				},
				commands: [show, exec],
				over: (ctx, spec): Specced => ({ ...ctx, spec }),
			}),
		],
		words: (argv, _run, routed) => rewritten(argv, routed),
		fallback,
		screen: (_ctx, program, run) => program.run(run.state.next()),
	});
}
