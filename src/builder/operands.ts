import { Refusal } from '../core/errors.ts';
import { scopeOf } from '../core/tree/builders.ts';
import { commandAt, landing, membersOf } from '../core/tree/landing.ts';
import type { CommandParser } from '../core/command.ts';
import { wordsBelow } from '../core/routing/fallback.ts';
import { spares } from '../core/tree/operands.ts';
import { namesSecret } from '../core/tree/options.ts';
import type { Field, Filled } from './fields.ts';

type Commands = readonly CommandParser<never>[];

/** The field the operand of the group at `group` is asked by. */
function operandField(commands: Commands, group: readonly string[]) {
	const parser = commandAt(commands, group);
	const operand = scopeOf(parser)?.spec.operand;
	if (parser === undefined || operand === undefined) return [];
	const field: Field = {
		kind: 'operand',
		names: [],
		metavar: operand.metavar,
		description: operand.description ?? '',
		required: true,
		secret:
			operand.value.choices === undefined
			&& namesSecret([], operand.metavar),
		operand: {
			group: [...group],
			verbs: wordsBelow(commands, group),
		},
	};
	return [field];
}

/** Where the builder opens: a group, and the operands typed on the way. */
export interface Opened {
	/** The names of the commands to the group. */
	readonly path: readonly string[];
	/** Each operand typed, a field filled in. */
	readonly given: readonly Filled[];
}

/**
 * Where `words` open the builder among `commands`: a refusal for words
 * that name nothing, or a leaf.
 */
export function openedAt(
	commands: Commands,
	words: readonly string[],
): Opened {
	const { command, path, operands, read } = landing(commands, words);
	if (read < words.length)
		throw new Refusal(
			`\`${words.slice(0, read + 1).join(' ')}\` names no command group`,
		);
	if (command !== undefined && membersOf(command) === undefined)
		throw new Refusal(
			`\`${words.join(' ')}\` is a command, not a group; run it with its options`,
		);
	return {
		path,
		given: operands.flatMap(({ group, word }) =>
			word === undefined
				? []
				: operandField(commands, group).map(field => ({
						field,
						value: word,
					})),
		),
	};
}

/**
 * The fields of the operands on the way to `path` that neither it nor
 * `given` holds, in their slots' order.
 */
export const operandsAsked = (
	commands: Commands,
	path: readonly string[],
	given: readonly Filled[] = [],
): Field[] => {
	const landed = landing(commands, path);
	return landed.operands.flatMap(({ group, word }) => {
		const spec = scopeOf(commandAt(commands, group))?.spec;
		return word !== undefined
			|| given.some(
				({ field }) => field.operand?.group.length === group.length,
			)
			|| (spec !== undefined
				&& spares(spec.operand, landed.path[group.length]))
			? []
			: operandField(commands, group);
	});
};
