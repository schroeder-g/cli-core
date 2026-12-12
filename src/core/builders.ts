import { object, or } from '@optique/core/constructs';
import { lineBreak, text } from '@optique/core/message';
import type { Message } from '@optique/core/message';
import { map } from '@optique/core/modifiers';
import type {
	Mode,
	Parser,
	ParserContext,
	Suggestion,
} from '@optique/core/parser';
import { command } from '@optique/core/primitives';
import type { NonEmptyString } from '@optique/core/nonempty';

import { copyOf } from '../args/copy.ts';
import { doc, nameOf, prose } from './command.ts';
import type {
	BareLeafSpec,
	Command,
	CommandBuilders,
	CommandParser,
	Context,
	GroupManifest,
	GroupSpec,
	LeafSpec,
	OperandGroupSpec,
	Planner,
	Screen,
} from './command.ts';
import { Refusal } from './errors.ts';
import { operandsOf } from './operands.ts';
import { flushCompleted, settled } from './resolve.ts';
import {
	COMMANDS_SECTION,
	FLAGS_SECTION,
	section,
	synopsis,
} from './synopsis.ts';

const NO_ARGS = object({});

// Optique closes a page on the deepest footer, so a leaf with none would
// show its group's.
const NO_FOOTER: Message = [];

/**
 * What group() knows of a group it built: its commands, its screen, and
 * an operand group's metavar.
 */
interface Built {
	readonly commands: readonly CommandParser<never>[];
	readonly screen?: Screen<never>;
	readonly operand?: NonEmptyString;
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
const GROUPS = new WeakMap<object, Built>();

// The leaves notBuilt plans, which Optique's parsers do not show.
const UNBUILT = new WeakSet<object>();

const TOLERANT = new WeakSet<object>();

/** `footer` as help closes a page on it, its lines kept as laid out. */
const footerMessage = (
	footer: string | readonly string[] | undefined,
): Message =>
	typeof footer === 'string' || footer === undefined
		? (prose(footer) ?? NO_FOOTER)
		: footer.flatMap((line, at) =>
				at === 0 ? [text(line)] : [lineBreak(), text(line)],
			);

/** One planner for every program's unbuilt leaves, so each is known. */
const notBuilt = () => {
	throw new Refusal('not built yet');
};

/** Every word that names `parser`: its name, then its aliases. */
const namesOf = (parser: CommandParser<never>) => {
	const [term] = parser.usage;
	return term?.type === 'command'
		? [term.name, ...(term.aliases ?? [])]
		: [];
};

/** Whether `parser` is a group, which the builder can open at. */
export const isGroup = (parser: object): boolean => GROUPS.has(parser);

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
	let read = 0;
	while (members !== undefined && read < words.length) {
		const word = words[read] ?? '';
		const found: CommandParser<C> | undefined = members.find(parser =>
			namesOf(parser).includes(word),
		);
		if (found !== undefined) {
			if (pending !== undefined) operands.push(pending);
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
					at: read + 1,
				};
			read++;
			continue;
		}
		if (pending === undefined || pending.word !== undefined) break;
		const quoted = word === '--';
		const typed = quoted ? words[read + 1] : word;
		if (typed === undefined) break;
		pending = { ...pending, word: typed, quoted };
		read += quoted ? 2 : 1;
	}
	if (pending !== undefined) operands.push(pending);
	return { command, path, operands, read };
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

/**
 * Whether `parser` is built: a leaf whose planner is not `notBuilt`,
 * or a group any command under which is.
 */
export const isBuilt = (parser: CommandParser<never>): boolean => {
	const members = membersOf(parser);
	return members === undefined
		? !UNBUILT.has(parser)
		: members.some(isBuilt);
};

/** Whether `parser` is a leaf that runs past a root or config refusal. */
export const isTolerant = (parser: object | undefined): boolean =>
	parser !== undefined && TOLERANT.has(parser);

/**
 * The screen of the group `path` names among `commands`, at any depth;
 * none when the path ends on a leaf, names nothing, or names a group
 * that is no place.
 */
export function screenAt<C extends Context>(
	commands: readonly CommandParser<C>[],
	path: readonly string[],
): Screen<C> | undefined {
	const found = commandAt(commands, path);
	return found === undefined
		? undefined
		: (GROUPS.get(found)?.screen as Screen<C> | undefined);
}

/**
 * `parser`, its `aliases` never suggested, which Optique offers beside
 * the name with no public key to hide them. Once the name is read the
 * state is an array, so only the words naming it are held back.
 */
function unoffering<C extends Context>(
	parser: CommandParser<C>,
	aliases: readonly string[],
): CommandParser<C> {
	const offered = (
		context: ParserContext<unknown>,
		suggestion: Suggestion,
	) =>
		Array.isArray(context.state)
		|| suggestion.kind !== 'literal'
		|| !aliases.includes(suggestion.text);

	const inner = parser.suggest.bind(parser) as (
		context: ParserContext<unknown>,
		prefix: string,
	) => Iterable<Suggestion> | AsyncIterable<Suggestion>;
	const suggest =
		parser.mode === 'async'
			? async function* (
					context: ParserContext<unknown>,
					prefix: string,
				) {
					for await (const suggestion of inner(context, prefix))
						if (offered(context, suggestion)) yield suggestion;
				}
			: function* (context: ParserContext<unknown>, prefix: string) {
					for (const suggestion of inner(
						context,
						prefix,
					) as Iterable<Suggestion>)
						if (offered(context, suggestion)) yield suggestion;
				};
	return Object.defineProperty(copyOf(parser), 'suggest', {
		value: suggest,
	});
}

/**
 * The command builders over one program's context, bound once so its
 * commands name the context nowhere else.
 */
export function builders<C extends Context>(): CommandBuilders<C> {
	function leaf<M extends Mode, T>(
		spec: LeafSpec<M, T, C>,
	): Parser<M, Command<C>, unknown>;

	function leaf(
		spec: BareLeafSpec<C>,
	): Parser<'sync', Command<C>, unknown>;

	function leaf<M extends Mode, T>(
		spec: BareLeafSpec<C> | LeafSpec<M, T, C>,
	): Parser<Mode, Command<C>, unknown> {
		const args: Parser<Mode, unknown, unknown> =
			'args' in spec ? spec.args : NO_ARGS;
		const plan = spec.plan as Planner<unknown, C>;
		const built = command(
			spec.name,
			map(section(FLAGS_SECTION, args), (value): Command<C> => ({
				plan: async ctx => {
					const resolved = await settled(value, ctx);
					flushCompleted(ctx.invocation);
					return plan(resolved, ctx);
				},
			})),
			{
				description: doc(spec.description),
				footer: footerMessage(spec.footer),
			},
		);
		if (plan === notBuilt) UNBUILT.add(built);
		if (spec.tolerant === true) TOLERANT.add(built);
		return built;
	}

	/**
	 * The group `spec` names, `inner` read after its name, known by
	 * `built`.
	 */
	const named = (
		{
			name,
			description,
			footer,
			aliases = [],
		}: Pick<
			GroupSpec<C>,
			'name' | 'description' | 'footer' | 'aliases'
		>,
		inner: Parser<Mode, Command<C>, unknown>,
		built: Built,
	): CommandParser<C> => {
		const [alias, ...more] = aliases;
		const parsed = command(name, inner, {
			description: doc(description),
			footer: footerMessage(footer),
			usageLine: synopsis,
			...(alias === undefined ? {} : { aliases: [alias, ...more] }),
		});
		const found =
			alias === undefined ? parsed : unoffering(parsed, aliases);
		GROUPS.set(found, built);
		return found;
	};

	const group = (spec: GroupSpec<C>): CommandParser<C> => {
		const [first, ...rest] = spec.commands;
		if (first === undefined)
			throw new Error(`${spec.name} holds no command`);
		return named(spec, section(COMMANDS_SECTION, or(first, ...rest)), {
			commands: spec.commands,
			screen: spec.screen,
		});
	};

	const operandGroup = <V, D extends C>(
		spec: OperandGroupSpec<C, V, D>,
	): CommandParser<C> =>
		named(spec, operandsOf(spec), {
			commands: spec.commands,
			operand: spec.operand.metavar,
		});

	const lazyGroup = (
		manifest: GroupManifest,
		plan: Planner<unknown, C>,
	): CommandParser<C> =>
		group({
			name: manifest.name,
			description: manifest.description,
			commands: Object.entries(manifest.leaves).map(
				([name, description]) => leaf({ name, description, plan }),
			),
		});

	return { leaf, group, operandGroup, lazyGroup, notBuilt };
}
