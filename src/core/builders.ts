import { object, or } from '@optique/core/constructs';
import type { Message } from '@optique/core/message';
import { map } from '@optique/core/modifiers';
import type {
	Mode,
	Parser,
	ParserContext,
	Suggestion,
} from '@optique/core/parser';
import { command } from '@optique/core/primitives';

import { doc, prose } from './command.ts';
import type {
	BareLeafSpec,
	Command,
	CommandBuilders,
	CommandParser,
	Context,
	GroupManifest,
	GroupSpec,
	LeafSpec,
	Planner,
	Screen,
} from './command.ts';
import { Refusal } from './errors.ts';
import {
	COMMANDS_SECTION,
	FLAGS_SECTION,
	section,
	synopsis,
} from './synopsis.ts';

const NO_ARGS = object({});

// Optique closes a command's page on the footer of the deepest command
// that has one, so a leaf with none would close on its group's.
const NO_FOOTER: Message = [];

/** What group() knows of a group it built: its commands and its screen. */
interface Built {
	readonly commands: readonly CommandParser<never>[];
	readonly screen?: Screen<never>;
}

// The parsers group() built, so a program can tell a group among its
// commands from a leaf, and find its screen, without reaching into
// Optique's parsers, which carry neither.
const GROUPS = new WeakMap<object, Built>();

// The leaves notBuilt plans, which Optique's parsers do not show.
const UNBUILT = new WeakSet<object>();

const TOLERANT = new WeakSet<object>();

/** One planner for every program's unbuilt leaves, so each is known. */
const notBuilt = (): never => {
	throw new Refusal('not built yet');
};

/**
 * `value` copied by its property descriptors: a spread drops what
 * Optique keeps on its parsers and their doc fragments as
 * non-enumerable properties.
 */
export const copyOf = <V extends object>(value: V): V =>
	Object.create(
		Object.getPrototypeOf(value),
		Object.getOwnPropertyDescriptors(value),
	);

/** Every word that names `parser`: its name, then its aliases. */
const namesOf = (parser: CommandParser<never>): readonly string[] => {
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
	// The table holds every program's groups; this one was built over
	// the context of the program whose commands led to it.
	GROUPS.get(parser)?.commands as
		| readonly CommandParser<C>[]
		| undefined;

/**
 * The command `path` names among `commands`, at any depth, by a name
 * or an alias; none when the path is empty, a word names nothing, or
 * it runs on past a leaf.
 */
export function commandAt<C extends Context>(
	commands: readonly CommandParser<C>[],
	path: readonly string[],
): CommandParser<C> | undefined {
	let members: readonly CommandParser<C>[] | undefined = commands;
	let found: CommandParser<C> | undefined;
	for (const name of path) {
		found = members?.find(parser => namesOf(parser).includes(name));
		if (found === undefined) return undefined;
		members = membersOf(found);
	}
	return found;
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
 * `parser`, its `aliases` never suggested. Optique suggests a command's
 * aliases beside its name, and keeps the key that would hide them
 * private. A command's state is an array once its name is read, so
 * only the words that name it are held back.
 */
function unoffering<C extends Context>(
	parser: CommandParser<C>,
	aliases: readonly string[],
): CommandParser<C> {
	const offered = (
		context: ParserContext<unknown>,
		suggestion: Suggestion,
	): boolean =>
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
				plan: ctx => plan(value, ctx),
			})),
			{
				description: doc(spec.description),
				footer: prose(spec.footer) ?? NO_FOOTER,
			},
		);
		if (plan === notBuilt) UNBUILT.add(built);
		if (spec.tolerant === true) TOLERANT.add(built);
		return built;
	}

	const group = ({
		name,
		description,
		footer,
		commands,
		screen,
		aliases = [],
	}: GroupSpec<C>): CommandParser<C> => {
		const [first, second, ...rest] = commands;
		const [alias, ...more] = aliases;
		const parsed = command(
			name,
			section(COMMANDS_SECTION, or(first, second, ...rest)),
			{
				description: doc(description),
				footer: prose(footer) ?? NO_FOOTER,
				usageLine: synopsis,
				...(alias === undefined ? {} : { aliases: [alias, ...more] }),
			},
		);
		const built =
			alias === undefined ? parsed : unoffering(parsed, aliases);
		GROUPS.set(built, { commands, screen });
		return built;
	};

	const lazyGroup = (
		manifest: GroupManifest,
		plan: Planner<unknown, C>,
	): CommandParser<C> => {
		const [first, second, ...rest] = Object.entries(
			manifest.leaves,
		).map(([name, description]) => leaf({ name, description, plan }));
		if (first === undefined || second === undefined)
			throw new Error(`${manifest.name} names fewer than two leaves`);
		return group({
			name: manifest.name,
			description: manifest.description,
			commands: [first, second, ...rest],
		});
	};

	return { leaf, group, lazyGroup, notBuilt };
}
