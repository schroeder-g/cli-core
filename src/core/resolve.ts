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

export interface WordsRead {
	/** Whether a `--` in `words` ends the options, not quoting an operand. */
	readonly ended: (words: readonly string[]) => boolean;
	readonly placed: (
		words: readonly string[],
	) => Pick<Invocation, 'leafAt' | 'operands'>;
}

interface Invoked {
	wordsRead?: WordsRead;
}

const SETTLERS = new WeakMap<
	object,
	(ctx: Context) => Promise<unknown>
>();

const INVOKED = new WeakMap<Invocation, Invoked>();

export function pending<T>(
	settle: (ctx: Context) => Promise<T>,
): Pending<T> {
	const held = Object.freeze({});
	SETTLERS.set(held, settle);
	return held as Pending<T>;
}

function isPlain(value: object): boolean {
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

async function settledIn(
	value: unknown,
	ctx: Context,
): Promise<unknown> {
	if (typeof value !== 'object' || value === null) return value;
	const settle = SETTLERS.get(value);
	if (settle) return settle(ctx);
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
 * Resolves one `Pending` at a time, in key order, and only in plain
 * objects and arrays; answers `value` itself where it holds none.
 */
export const settled = <T>(
	value: T,
	ctx: Context,
): Promise<Settled<T>> => settledIn(value, ctx) as Promise<Settled<T>>;

/**
 * Calls `announce` at most once, at the first flush after the
 * invocation falls due: from the start when it `completes`, else once
 * a splice completes it.
 */
export function invocationOf(
	program: string,
	argv: readonly string[],
	announce: (words: readonly string[]) => void,
	completes = false,
): Invocation {
	const words = [...argv];
	let due = completes;
	let written = false;
	const invoked: Invoked = {};

	// Placed afresh on every read, so a splice never leaves it stale.
	const placed = () => invoked.wordsRead?.placed(words);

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
			due ||= completing && !written;
		},
		flush: () => {
			if (!due) return;
			due = false;
			written = true;
			announce(words);
		},
	};
	INVOKED.set(invocation, invoked);
	return invocation;
}

export function tellWordsRead(
	invocation: Invocation,
	wordsRead: WordsRead,
): void {
	const invoked = INVOKED.get(invocation);
	if (invoked) invoked.wordsRead = wordsRead;
}

/** Whether a `--` before `at`, the words' end by default, ends options. */
function endsOptions(
	invocation: Invocation,
	at = invocation.words.length,
): boolean {
	const before = invocation.words.slice(0, at);
	return (
		INVOKED.get(invocation)?.wordsRead?.ended(before)
		?? before.includes(OPTIONS_END)
	);
}

const quoted = (word: string, ended = false): string[] =>
	word.startsWith('-') && !ended ? [OPTIONS_END, word] : [word];

/**
 * A cancel by `resolver` ends the run with exit 0, and a word `parser`
 * refuses throws a {@link UsageError}.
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
	if (!resolution) throw new Exit(0);
	const parsed = await parser.parse(resolution.word);
	if (!parsed.success)
		throw new UsageError(
			formatMessage(parsed.error, { colors: false }),
		);
	return { resolution, value: parsed.value };
}

/**
 * Splices the resolved word into the invocation after every word, as a
 * leaf's last positional: behind a `--` where it starts with `-`,
 * unless a `--` before it ended the options. Its `completes` makes the
 * run's completed line due, as `Invocation.splice` takes it.
 */
export function appended(
	invocation: Invocation,
	resolution: Resolution,
): void {
	const { word, completes } = resolution;
	invocation.splice(
		invocation.words.length,
		quoted(word, endsOptions(invocation)),
		completes,
	);
}

/**
 * Splices the resolved word into the invocation where the operand of
 * the group `name` names goes, left out, else after every word: behind
 * a `--` where it starts with `-`, unless a `--` before it ended the
 * options. Its `completes` makes the run's completed line due, as
 * `Invocation.splice` takes it.
 */
export function operandSpliced(
	invocation: Invocation,
	name: string,
	resolution: Resolution,
): void {
	const { word, completes } = resolution;
	const left = invocation.operands.find(
		({ group, word: typed }) =>
			group.at(-1) === name && typed === undefined,
	);
	const at = left?.at ?? invocation.words.length;
	invocation.splice(
		at,
		quoted(word, endsOptions(invocation, at)),
		completes,
	);
}
