import { object } from '@optique/core/constructs';
import { formatMessage } from '@optique/core/message';
import { parseAsync } from '@optique/core/parser';
import type { Mode, Parser } from '@optique/core/parser';
import { command, constant } from '@optique/core/primitives';

import { scopeOf } from './builders.ts';
import { commandAt, landing } from './landing.ts';
import type { Scope } from './landing.ts';
import type { CommandParser, Context } from '../command.ts';
import { UsageError } from '../errors.ts';
import { settledOperand, spares } from './operands.ts';

type AnyParser = Parser<Mode, unknown, unknown>;

/** What the words read for each operand group on the way. */
interface Read {
	readonly operand?: unknown;
	readonly verb?: unknown;
}

/**
 * The operand values `words` give along `path`, parsed together as a
 * run parses them, so a value derived from another's reads it.
 */
async function valuesAlong(
	path: readonly string[],
	scopes: readonly (Scope | undefined)[],
	words: readonly string[],
): Promise<unknown[]> {
	// oxlint-disable-next-line unicorn/no-useless-undefined -- `constant` requires the value it parses to
	let chain: AnyParser = constant(undefined);
	for (let at = path.length - 1; at >= 0; at--) {
		const slot = scopes[at]?.slot;
		chain = command(
			path[at] ?? '',
			slot === undefined
				? chain
				: object({ operand: slot, verb: chain }),
		);
	}
	const parsed = await parseAsync(chain, [...words]);
	if (!parsed.success)
		throw new UsageError(
			formatMessage(parsed.error, { colors: false }),
		);
	const values: unknown[] = [];
	let read = parsed.value as Read | undefined;
	for (const scope of scopes) {
		if (scope === undefined) continue;
		values.push(read?.operand);
		read = read?.verb as Read | undefined;
	}
	return values;
}

/** The scope of each command on `path` among `commands`, if any. */
const scopesOn = <C extends Context>(
	commands: readonly CommandParser<C>[],
	path: readonly string[],
) =>
	path.map((_, at) =>
		scopeOf(commandAt(commands, path.slice(0, at + 1))),
	);

/**
 * Throws the `UsageError` a run of `words` meets where an operand's
 * value refuses the word typed for it.
 */
export async function readOperands<C extends Context>(
	commands: readonly CommandParser<C>[],
	words: readonly string[],
): Promise<void> {
	const { path, operands } = landing(commands, words);
	if (operands.length > 0)
		await valuesAlong(path, scopesOn(commands, path), words);
}

/**
 * `ctx` scoped by each operand group `words` cross or land on, in turn:
 * its operand typed, or left out and resolved, handed to its `over`.
 */
export async function scopedAt<C extends Context>(
	commands: readonly CommandParser<C>[],
	words: readonly string[],
	ctx: C,
): Promise<C> {
	const { path, operands } = landing(commands, words);
	const scopes = scopesOn(commands, path);
	if (operands.length === 0) return ctx;
	const values = await valuesAlong(path, scopes, words);
	let scoped: Context = ctx;
	for (const [at, { group, word }] of operands.entries()) {
		const spec = scopes[group.length - 1]?.spec;
		if (spec === undefined) continue;
		const typed = { word, value: values[at] };
		const operand = spares(spec.operand, path[group.length])
			? typed
			: await settledOperand(scoped, spec.name, spec.operand, typed);
		scoped = spec.over(scoped, operand);
	}
	return scoped as C;
}
