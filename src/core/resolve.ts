import { formatMessage } from '@optique/core/message';
import type { Mode } from '@optique/core/parser';
import type { ValueParser } from '@optique/core/valueparser';

import { copyOf } from '../args/copy.ts';
import type {
	Context,
	Invocation,
	Resolution,
	Resolver,
} from './command.ts';
import { UsageError } from './errors.ts';
import { Exit } from './exit.ts';

const OPTIONS_END = '--';

declare const PENDING: unique symbol;

/** A word left out, which the run resolves before its leaf plans. */
export interface Pending<T> {
	readonly [PENDING]: T;
}

/** Whether `T` holds a `Pending` in its plain objects and arrays. */
type Holds<T> =
	T extends Pending<unknown>
		? true
		: T extends (...args: never[]) => unknown
			? false
			: T extends readonly (infer E)[]
				? Holds<E>
				: T extends object
					? { [K in keyof T]-?: Holds<T[K]> }[keyof T]
					: false;

/** `T`, each `Pending` in its plain objects and arrays resolved. */
export type Settled<T> = 0 extends 1 & T
	? T
	: T extends Pending<infer U>
		? U
		: true extends Holds<T>
			? { [K in keyof T]: Settled<T[K]> }
			: T;

/** What a run reads of its words, as they stand when it is asked. */
export interface WordsRead {
	/** Whether a `--` among the words ends the options. */
	readonly ended: (words: readonly string[]) => boolean;
	/**
	 * Where among `words` the leaf's own words start, and where each
	 * operand on its path stands or goes.
	 */
	readonly placed: (
		words: readonly string[],
	) => Pick<Invocation, 'leafAt' | 'operands'>;
}

/** What one run's invocation reports to the run that made it. */
interface Invoked {
	readonly flush: () => void;
	read?: WordsRead;
}

const SETTLERS = new WeakMap<
	object,
	(ctx: Context) => Promise<unknown>
>();

const INVOKED = new WeakMap<Invocation, Invoked>();

/** A value standing for a word left out, which `settle` resolves. */
export function pending<T>(
	settle: (ctx: Context) => Promise<T>,
): Pending<T> {
	const held = Object.freeze({});
	SETTLERS.set(held, settle);
	return held as Pending<T>;
}

const isPlain = (value: object): boolean => {
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
};

async function settledIn(
	value: unknown,
	ctx: Context,
): Promise<unknown> {
	if (typeof value !== 'object' || value === null) return value;
	const settle = SETTLERS.get(value);
	if (settle !== undefined) return settle(ctx);
	if (Array.isArray(value)) {
		const items: unknown[] = [];
		for (const item of value) items.push(await settledIn(item, ctx));
		return items.every((item, at) => item === value[at])
			? value
			: items;
	}
	if (!isPlain(value)) return value;
	let copy: object | undefined;
	for (const key of Reflect.ownKeys(value)) {
		const item: unknown = Reflect.get(value, key);
		const now = await settledIn(item, ctx);
		if (now === item) continue;
		copy ??= copyOf(value);
		Object.defineProperty(copy, key, { value: now });
	}
	return copy ?? value;
}

/**
 * `value` with each `Pending` in its plain objects and arrays resolved
 * over `ctx`, one at a time, in key order; `value` itself where it
 * holds none.
 */
export const settled = <T>(
	value: T,
	ctx: Context,
): Promise<Settled<T>> => settledIn(value, ctx) as Promise<Settled<T>>;

/**
 * The invocation of `program` over `argv`, `announce`d once due: from
 * the start when it `completes`, else once a splice completes it.
 */
export function invocationOf(
	program: string,
	argv: readonly string[],
	announce: (words: readonly string[]) => void,
	completes = false,
): Invocation {
	const words = [...argv];
	let due = completes;
	const invoked: Invoked = {
		flush: () => {
			if (!due) return;
			due = false;
			announce(words);
		},
	};

	// Re-read from the words as they stand: no splice leaves one behind.
	const placed = () => invoked.read?.placed(words);

	const invocation: Invocation = {
		program,
		words,
		get leafAt() {
			return placed()?.leafAt ?? words.length;
		},
		get operands() {
			return placed()?.operands ?? [];
		},
		splice: (at, more, completing) => {
			words.splice(at, 0, ...more);
			due ||= completing;
		},
	};
	INVOKED.set(invocation, invoked);
	return invocation;
}

/** Tells `invocation` how its run reads its words. */
export const reading = (
	invocation: Invocation,
	read: WordsRead,
): void => {
	const invoked = INVOKED.get(invocation);
	if (invoked !== undefined) invoked.read = read;
};

/** Writes `invocation`'s completed line, if one is due. */
export const flushCompleted = (invocation: Invocation): void =>
	INVOKED.get(invocation)?.flush();

/** Whether a `--` among `invocation`'s words ends the options. */
const endsOptions = (invocation: Invocation): boolean =>
	INVOKED.get(invocation)?.read?.ended(invocation.words)
	?? invocation.words.includes(OPTIONS_END);

/**
 * `word` as it is spliced: after a `--` where it would read as an
 * option.
 */
const quoted = (word: string, ended = false): string[] =>
	word.startsWith('-') && !ended ? [OPTIONS_END, word] : [word];

/**
 * The word `resolver` supplies for `metavar`, parsed by `parser`: a
 * cancel ends the run, exit 0, and a word it refuses is a usage error.
 */
export async function resolvedWord<C extends Context, T>(
	ctx: C,
	resolver: Resolver<C>,
	metavar: string,
	parser: ValueParser<Mode, T>,
): Promise<{ readonly resolution: Resolution; readonly value: T }> {
	const resolution = await resolver(ctx, {
		metavar,
		words: ctx.invocation.words,
	});
	if (resolution === undefined) throw new Exit(0);
	const parsed = await parser.parse(resolution.word);
	if (!parsed.success)
		throw new UsageError(
			formatMessage(parsed.error, { colors: false }),
		);
	return { resolution, value: parsed.value };
}

/** Splices `resolution` after every word, as a leaf's last positional. */
export function appended(
	invocation: Invocation,
	{ word, completes }: Resolution,
): void {
	invocation.splice(
		invocation.words.length,
		quoted(word, endsOptions(invocation)),
		completes,
	);
}

/**
 * Splices `resolution` as the operand of the group `name`, after its
 * name, behind a `--` where it starts with `-`.
 */
export function operandSpliced(
	invocation: Invocation,
	name: string,
	{ word, completes }: Resolution,
): void {
	const left = invocation.operands.find(
		({ group, word: typed }) =>
			group.at(-1) === name && typed === undefined,
	);
	invocation.splice(
		left?.at ?? invocation.words.length,
		quoted(word),
		completes,
	);
}
