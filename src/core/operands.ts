import { object, or } from '@optique/core/constructs';
import { message, text } from '@optique/core/message';
import { map, optional } from '@optique/core/modifiers';
import type { DocFragment } from '@optique/core/doc';
import type {
	DocState,
	Mode,
	Parser,
	ParserContext,
	ParserResult,
	Suggestion,
} from '@optique/core/parser';
import { argument } from '@optique/core/primitives';

import { overriding } from '../args/copy.ts';
import { isAction, nameOf, prose } from './command.ts';
import type {
	Action,
	Awaitable,
	Command,
	CommandParser,
	Context,
	Operand,
	OperandGroupSpec,
	OperandSpec,
} from './command.ts';
import type { Plan } from './plan.ts';
import { operandSpliced, resolvedWord } from './resolve.ts';
import {
	COMMANDS_SECTION,
	OPERAND_SECTION,
	section,
} from './synopsis.ts';

type AnyParser = Parser<Mode, unknown, unknown>;

type Exec = {
	readonly exec?: { readonly commandPath?: readonly string[] };
};

/** What the operand and the verb parse to, the word typed beside them. */
interface Read<V, D extends Context> {
	readonly operand: V | undefined;
	readonly verb: Command<D>;
	readonly word: string | undefined;
}

// The word each operand was read from, by the state its parse left.
const WORDS = new WeakMap<object, string>();

// What a verb its group's operand spares parsed to.
const SPARED = new WeakSet<object>();

// Internal to Optique, and pinned by src/args/__tests__/optique.test.ts:
// the commands read so far, the innermost last.
const commandPathOf = (context: ParserContext<unknown>) =>
	(context as Exec).exec?.commandPath;

/**
 * What refuses an operand typed after one of its group's verbs. The
 * slot's own error never prints, an `object` putting its own in its
 * place, so the run writes this from where its words landed.
 */
export const goesBefore = (metavar: string): string =>
	`${metavar} goes before the command.`;

const answered = <T>(mode: Mode, value: T): T | Promise<T> =>
	mode === 'async' ? Promise.resolve(value) : value;

const then = <T, U>(
	value: T | Promise<T>,
	next: (resolved: T) => U,
): U | Promise<U> =>
	value instanceof Promise ? value.then(next) : next(value);

/** No suggestion, as a parser of `mode` answers one. */
const none = (
	mode: Mode,
): Iterable<Suggestion> | AsyncIterable<Suggestion> =>
	mode === 'async' ? (async function* () {})() : [];

const fieldOf = (state: unknown, key: string): unknown =>
	typeof state === 'object' && state !== null
		? (state as Record<string, unknown>)[key]
		: undefined;

/**
 * The operand's parser: it reads a word only while its group's name is
 * the last command read, so never after a verb, and a `--` before the
 * word quotes that word alone.
 */
function slotOf<V, C extends Context>(
	name: string,
	{ metavar, value, description }: OperandSpec<V, C>,
): AnyParser {
	const valued =
		value.metavar === metavar ? value : overriding(value, { metavar });
	const inner = section(
		OPERAND_SECTION,
		optional(argument(valued, { description: prose(description) })),
	) as AnyParser;

	const atGroup = (context: ParserContext<unknown>) =>
		commandPathOf(context)?.at(-1) === name;

	const read = (
		context: ParserContext<unknown>,
		result: ParserResult<unknown>,
	): ParserResult<unknown> => {
		if (!result.success) return result;
		const word = result.consumed.at(-1);
		const { state } = result.next;
		if (
			word !== undefined
			&& typeof state === 'object'
			&& state !== null
		)
			WORDS.set(state, word);
		return result.consumed[0] === '--'
			? {
					...result,
					next: {
						...result.next,
						optionsTerminated: context.optionsTerminated,
					},
				}
			: result;
	};

	return overriding(inner, {
		parse: context =>
			atGroup(context)
				? then(inner.parse(context), result => read(context, result))
				: answered(inner.mode, {
						success: false,
						consumed: 0,
						error: message`${text(goesBefore(metavar))}`,
					}),
		suggest: (context, prefix) =>
			atGroup(context)
				? inner.suggest(context, prefix)
				: none(inner.mode),
	} as Partial<AnyParser>);
}

/**
 * `verbs`, offering none while a `--` waits to quote the operand. Their
 * state is an array once a verb is read, a nested group's `--` then
 * passed on to it.
 */
const quietWhileQuoting = (verbs: AnyParser): AnyParser =>
	overriding(verbs, {
		suggest: (context, prefix) =>
			!Array.isArray(context.state)
			&& context.buffer.length === 1
			&& context.buffer[0] === '--'
				? none(verbs.mode)
				: verbs.suggest(context, prefix),
	} as Partial<AnyParser>);

const listsOperand = (fragment: DocFragment, metavar: string) =>
	fragment.type === 'section'
	&& fragment.title === OPERAND_SECTION
	&& fragment.entries.some(
		({ term }) => term.type === 'argument' && term.metavar === metavar,
	);

/**
 * The operand and the verbs as one parser whose usage keeps the operand
 * before the verbs, where Optique's would list it after them, and whose
 * help lists the operand on the group's own page alone.
 */
function orderedOver(
	slot: AnyParser,
	verbs: AnyParser,
	metavar: string,
): AnyParser {
	const fields = object({ operand: slot, verb: verbs }) as AnyParser;
	const unread = fieldOf(fields.initialState, 'verb');

	const pastVerb = (state: DocState<unknown>) =>
		state.kind === 'available'
		&& fieldOf(state.state, 'verb') !== unread;

	return overriding(fields, {
		usage: [
			{ type: 'sequence', terms: [...slot.usage, ...verbs.usage] },
		],
		getDocFragments: (state, defaultValue) => {
			const docs = fields.getDocFragments(state, defaultValue);
			return pastVerb(state)
				? {
						...docs,
						fragments: docs.fragments.filter(
							fragment => !listsOperand(fragment, metavar),
						),
					}
				: docs;
		},
		complete: (state, exec) =>
			then(fields.complete(state, exec), result => {
				if (!result.success) return result;
				const read = fieldOf(state, 'operand');
				return {
					...result,
					value: {
						...(result.value as object),
						word:
							typeof read === 'object' && read !== null
								? WORDS.get(read)
								: undefined,
					},
				};
			}),
	} as Partial<AnyParser>);
}

/**
 * Whether `operand` spares `verb`, the name of one of its group's
 * verbs.
 */
export const spares = (
	{ spareFor = [] }: Pick<OperandSpec<unknown>, 'spareFor'>,
	verb: string | undefined,
): boolean => verb !== undefined && spareFor.includes(verb);

/** `verb`, what it parses to known as spared. */
const spared = (verb: AnyParser): AnyParser =>
	overriding(verb, {
		complete: (state, exec) =>
			then(verb.complete(state, exec), result => {
				const { value } = result as { value?: unknown };
				if (
					result.success
					&& typeof value === 'object'
					&& value !== null
				)
					SPARED.add(value);
				return result;
			}),
	} as Partial<AnyParser>);

/** `action`, run over `ctx` whatever context its run is handed. */
const runOver = <D extends Context>(
	action: Action<D>,
	ctx: D,
): Action<D> => overriding(action, { run: () => action.run(ctx) });

/** What a verb planned, its action bound to the context it planned over. */
const boundTo = <D extends Context>(
	result: Plan<D> | Action<D>,
	ctx: D,
): Plan<D> | Action<D> => {
	if (isAction(result)) return runOver(result, ctx);
	return result.then === undefined
		? result
		: overriding(result, { then: runOver(result.then, ctx) });
};

/**
 * `typed`, or where it was left out, the word the operand's resolver
 * supplies, parsed by its value and spliced after the group's name.
 */
export async function settledOperand<C extends Context, V>(
	ctx: C,
	name: string,
	{ metavar, value, resolve }: OperandSpec<V, C>,
	typed: Operand<V>,
): Promise<Operand<V>> {
	if (typed.word !== undefined || resolve === undefined) return typed;
	const resolved = await resolvedWord(ctx, resolve, metavar, value);
	operandSpliced(ctx.invocation, name, resolved.resolution);
	return { word: resolved.resolution.word, value: resolved.value };
}

/**
 * Plans `verb` over the context `over` gives for `operand`. An operand
 * left out with no resolver reaches `over` as typed, neither a word nor
 * a value.
 */
function plannedOver<C extends Context, V, D extends C>(
	{ name, operand: spec, over }: OperandGroupSpec<C, V, D>,
	operand: Operand<V>,
	verb: Command<D>,
): (ctx: C) => Awaitable<Plan<D> | Action<D>> {
	return async ctx => {
		const scoped = over(
			ctx,
			SPARED.has(verb)
				? operand
				: await settledOperand(ctx, name, spec, operand),
		);
		return boundTo(await verb.plan(scoped), scoped);
	};
}

/**
 * What an operand group parses after its name, its operand then one of
 * its verbs, which plans over the context its `over` gives; and its
 * operand's own parser.
 */
export function operandsOf<C extends Context, V, D extends C>(
	spec: OperandGroupSpec<C, V, D> & {
		readonly commands: readonly CommandParser<D>[];
	},
): {
	readonly parser: Parser<Mode, Command<C>, unknown>;
	readonly slot: AnyParser;
} {
	const { name, operand } = spec;
	const commands: readonly CommandParser<D>[] = spec.commands;
	const [first, ...rest] = commands.map(verb =>
		spares(operand, nameOf(verb))
			? (spared(verb) as typeof verb)
			: verb,
	);
	if (first === undefined) throw new Error(`${name} holds no command`);
	const slot = slotOf(name, operand);
	const parser = map(
		orderedOver(
			slot,
			quietWhileQuoting(section(COMMANDS_SECTION, or(first, ...rest))),
			operand.metavar,
		),
		(read): Command<C> => {
			const { operand: value, verb, word } = read as Read<V, D>;
			return {
				plan: plannedOver(
					spec,
					{ word, value },
					verb,
				) as Command<C>['plan'],
			};
		},
	);
	return { parser, slot };
}
