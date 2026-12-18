import type { Mode, Parser } from '@optique/core/parser';
import type { NonEmptyString } from '@optique/core/nonempty';

import { nameOf } from '../command.ts';
import type {
	CommandParser,
	Context,
	Member,
	OperandGroupSpec,
	Screen,
} from '../command.ts';

/**
 * What group() knows of a group it built: its commands, its screen, and
 * an operand group's metavar.
 */
export interface Built {
	readonly commands: readonly CommandParser<never>[];
	readonly screen?: Screen<never, never, never>;
	readonly operand?: NonEmptyString;
	/** Its commands as declared, each route in place of its stand-in. */
	readonly declared: readonly Member<never>[];
	/** The same group over other commands, a route's loaded say. */
	readonly remake: (
		commands: readonly CommandParser<never>[],
	) => CommandParser<never>;
	readonly footer?: string | readonly string[];
	readonly operandDescription?: string;
	/** An operand group's spec, and the parser of its operand alone. */
	readonly scope?: Scope;
}

/** What an operand group reads its operand by and scopes it over. */
export interface Scope {
	readonly spec: OperandGroupSpec<Context, unknown, Context>;
	readonly slot: Parser<Mode, unknown, unknown>;
}

/** Where words land among a program's commands. */
export interface Landing<C extends Context> {
	readonly command: CommandParser<C> | undefined;
	/** The names of the commands landed through, the operands left out. */
	readonly path: readonly string[];
	/** Each operand group's operand on the way, typed or not. */
	readonly operands: readonly LandedOperand[];
	/** How many of the words were read. */
	readonly read: number;
}

/** An operand group's operand as the words left it. */
export interface LandedOperand {
	/** The path to its group. */
	readonly group: readonly string[];
	readonly metavar: NonEmptyString;
	/** The word typed for it; none when it was left out. */
	readonly word?: string;
	/** Whether a `--` before the word quoted it. */
	readonly quoted: boolean;
	/** Where among the words it stands, or would: after its group's name. */
	readonly at: number;
}

// The parsers group() built, so a program can tell a group among its
// commands from a leaf, and find its screen, without reaching into
// Optique's parsers, which carry neither.
export const GROUPS = new WeakMap<object, Built>();

/** Every word that names `parser`: its name, then its aliases. */
export const namesOf = (parser: CommandParser<never>) => {
	const [term] = parser.usage;
	return term?.type === 'command'
		? [term.name, ...(term.aliases ?? [])]
		: [];
};

/** Whether `parser` is a group, which the builder can open at. */
export const isGroup = (parser: object): boolean => GROUPS.has(parser);

export const isLeaf = <C extends Context>(
	parser: CommandParser<C> | undefined,
): parser is CommandParser<C> => !!parser && !isGroup(parser);

export const leafOf = <C extends Context>({
	command,
}: Landing<C>): CommandParser<C> | undefined =>
	isLeaf(command) ? command : undefined;

/**
 * The commands of the group `parser` is, in help's order; none for a
 * leaf, or a parser no group() built.
 */
export const membersOf = <C extends Context>(
	parser: CommandParser<C>,
): readonly CommandParser<C>[] | undefined =>
	// Built over the context of the program whose commands led to it.
	GROUPS.get(parser)?.commands as
		| readonly CommandParser<C>[]
		| undefined;

/**
 * How `words` land among `commands`, through groups and each operand,
 * typed or quoted by a `--`, a verb's name winning over an operand; the
 * walk stops at a leaf or at the first word it cannot place.
 */
export function landing<C extends Context>(
	commands: readonly CommandParser<C>[],
	words: readonly string[],
): Landing<C> {
	const path: string[] = [];
	const operands: LandedOperand[] = [];
	let members: readonly CommandParser<C>[] | undefined = commands;
	let command: CommandParser<C> | undefined;
	let pending: LandedOperand | undefined;
	let consumed = 0;
	while (members && consumed < words.length) {
		const word = words[consumed] ?? '';
		const found: CommandParser<C> | undefined = members.find(parser =>
			namesOf(parser).includes(word),
		);
		if (found) {
			if (pending) operands.push(pending);
			pending = undefined;
			command = found;
			path.push(nameOf(found));
			members = membersOf(found);
			const metavar = GROUPS.get(found)?.operand;
			if (metavar !== undefined)
				pending = {
					group: [...path],
					metavar,
					quoted: false,
					at: consumed + 1,
				};
			consumed++;
			continue;
		}
		if (!pending || pending.word !== undefined) break;
		const quoted = word === '--';
		const typed = quoted ? words[consumed + 1] : word;
		if (typed === undefined) break;
		pending = { ...pending, word: typed, quoted };
		consumed += quoted ? 2 : 1;
	}
	if (pending) operands.push(pending);
	return { command, path, operands, read: consumed };
}

/**
 * The command `path` names among `commands`, at any depth, by a name
 * or an alias, through each operand group's operand; none when the
 * path is empty, a word names nothing, or it runs on past a leaf.
 */
export function commandAt<C extends Context>(
	commands: readonly CommandParser<C>[],
	path: readonly string[],
): CommandParser<C> | undefined {
	const landed = landing(commands, path);
	return landed.read === path.length ? landed.command : undefined;
}
