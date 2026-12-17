import { object, or } from '@optique/core/constructs';
import { formatMessage, lineBreak, text } from '@optique/core/message';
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
import { string } from '@optique/core/valueparser';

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
	Member,
	OperandGroupSpec,
	OperandManifest,
	OperandScope,
	Planner,
	Route,
	Screen,
} from './command.ts';
import {
	assertDeclares,
	assertFlags,
	assertModes,
	declareEffects,
	effectLines,
	writing,
} from './effects.ts';
import { Failure, Refusal } from './errors.ts';
import { operandsOf } from './operands.ts';
import { flushCompleted, settled } from './resolve.ts';
import { optionsOf } from './spelling.ts';
import {
	COMMANDS_SECTION,
	FLAGS_SECTION,
	section,
	synopsis,
} from './synopsis.ts';

const NO_ARGS = object({});

export const PARAGRAPH_BREAK = '\n\n';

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

/** What a group was declared with, as routing and its manifest read it. */
export interface Declared {
	readonly members: readonly Member<never>[];
	readonly remake: Built['remake'];
	readonly footer?: string | readonly string[];
	readonly operand?: OperandManifest;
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

/** What closes the description of a command that only refuses. */
export const NOT_BUILT_MARK = ' (not built)';

// Each command's description as its spec or route wrote it, which a
// marked one no longer shows.
const DECLARED = new WeakMap<object, string>();

/** `description` as a listing prints it: marked unless `built`. */
export const listedAs = (
	description: string,
	built: boolean,
): string => (built ? description : `${description}${NOT_BUILT_MARK}`);

/** `description` without the mark a listing closed it on, if any. */
const unmarked = (description: string): string =>
	description.endsWith(NOT_BUILT_MARK)
		? description.slice(0, -NOT_BUILT_MARK.length)
		: description;

const described = (description: string, built: boolean): Message =>
	doc(listedAs(description, built));

/**
 * The description `parser` was declared with, the mark left out; none
 * for a parser no builder here made.
 */
export const declaredDescription = (
	parser: object,
): string | undefined => DECLARED.get(parser);

/**
 * `operand`, its description as text: code that is not type-checked
 * may hand a message, as a leaf's argument takes.
 */
const worded = <O extends { readonly description?: string }>(
	operand: O,
): O => {
	const description: unknown = operand.description;
	return Array.isArray(description)
		? {
				...operand,
				description: formatMessage(description as Message, {
					colors: false,
					quotes: false,
				}),
			}
		: operand;
};

/** `footer` as help closes a page on it, its lines kept as laid out. */
const footerMessage = (
	footer: string | readonly string[] | undefined,
): Message =>
	typeof footer === 'string' || footer === undefined
		? (prose(footer) ?? NO_FOOTER)
		: footer.flatMap((line, at) =>
				at === 0 ? [text(line)] : [lineBreak(), text(line)],
			);

/** `parts` a paragraph apart, an empty one left out. */
export const paragraphs = (
	...parts: readonly (Message | undefined)[]
): Message =>
	parts
		.filter(
			(part): part is Message => part !== undefined && part.length > 0,
		)
		.flatMap((part, at) =>
			at === 0 ? part : [...doc(PARAGRAPH_BREAK), ...part],
		);

// Optique prints a footer the args report in place of the command's own,
// so `head` opens that one too.
const opening = <M extends Mode, T>(
	parser: Parser<M, T, unknown>,
	head: Message,
): Parser<M, T, unknown> =>
	Object.defineProperty(copyOf(parser), 'getDocFragments', {
		value: (
			...args: Parameters<Parser<M, T, unknown>['getDocFragments']>
		) => {
			const fragments = parser.getDocFragments(...args);
			return fragments.footer === undefined
				? fragments
				: Object.assign(copyOf(fragments), {
						footer: paragraphs(head, fragments.footer),
					});
		},
	});

/** One planner for every program's unbuilt leaves, so each is known. */
const notBuilt = () => {
	throw new Refusal('not built yet');
};

/** Every word that names `parser`: its name, then its aliases. */
export const namesOf = (parser: CommandParser<never>) => {
	const [term] = parser.usage;
	return term?.type === 'command'
		? [term.name, ...(term.aliases ?? [])]
		: [];
};

/** Whether `member` is a route, not a built command. */
export const isRoute = <C extends Context>(
	member: Member<C>,
): member is Route<C> => !('parse' in member);

/** Whether `word` names `member`, by its name or an alias. */
export const names = (member: Member<never>, word: string): boolean =>
	isRoute(member)
		? member.name === word || (member.aliases ?? []).includes(word)
		: namesOf(member).includes(word);

/** Throws unless `route` loads something: a command, or its group. */
export const assertLoads = (
	route: Route<never>,
	above: readonly string[] = [],
): void => {
	if (route.load === undefined && route.group === undefined)
		throw new Error(
			`${[...above, route.name].join(' ')} has nothing to load`,
		);
};

/**
 * What the group `parser` was declared with; none for a leaf, or a
 * parser no group() built.
 */
export const declaredOf = (parser: object): Declared | undefined => {
	const built = GROUPS.get(parser);
	return built === undefined
		? undefined
		: {
				members: built.declared,
				remake: built.remake,
				footer: built.footer,
				operand:
					built.operand === undefined
						? undefined
						: {
								metavar: built.operand,
								description: built.operandDescription,
							},
			};
};

/** The operand group `parser` is, as its operand is read and scoped. */
export const scopeOf = (
	parser: object | undefined,
): Scope | undefined =>
	parser === undefined ? undefined : GROUPS.get(parser)?.scope;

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
 * or a group any command under which is; a route's stand-in answers
 * for its route.
 */
export const isBuilt = (parser: CommandParser<never>): boolean => {
	const members = membersOf(parser);
	return members === undefined
		? !UNBUILT.has(parser)
		: anyBuilt(members);
};

/** Whether a group of `commands` is built: any of them is. */
function anyBuilt(commands: readonly CommandParser<never>[]): boolean {
	return commands.some(isBuilt);
}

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
 * commands name the context nowhere else. Given `records`, a leaf that
 * declares any other is refused as it is built.
 */
export function builders<C extends Context, R extends string = string>(
	records?: readonly R[],
): CommandBuilders<C, R> {
	function leaf<M extends Mode, T>(
		spec: LeafSpec<M, T, C, R>,
	): Parser<M, Command<C, R>, unknown>;

	function leaf(
		spec: BareLeafSpec<C, R>,
	): Parser<'sync', Command<C, R>, unknown>;

	function leaf<M extends Mode, T>(
		spec: BareLeafSpec<C, R> | LeafSpec<M, T, C, R>,
	): Parser<Mode, Command<C, R>, unknown> {
		const args: Parser<Mode, unknown, unknown> =
			'args' in spec ? spec.args : NO_ARGS;
		const plan = spec.plan as Planner<unknown, C>;
		if (spec.effects !== undefined) {
			assertModes(spec.name, spec.effects);
			assertFlags(spec.name, spec.effects, optionsOf(args.usage).names);
			if (records !== undefined)
				assertDeclares(spec.name, spec.effects, records);
		}
		const effects = footerMessage(effectLines(spec.effects ?? {}));
		const planned = map(
			section(FLAGS_SECTION, args),
			(value): Command<C, R> => ({
				plan: async ctx => {
					const resolved = await settled(value, ctx);
					flushCompleted(ctx.invocation);
					return plan(resolved, ctx);
				},
			}),
		);
		const built = command(
			spec.name,
			effects.length === 0 ? planned : opening(planned, effects),
			{
				description: described(spec.description, plan !== notBuilt),
				footer: paragraphs(effects, footerMessage(spec.footer)),
			},
		);
		DECLARED.set(built, spec.description);
		if (spec.effects !== undefined) declareEffects(built, spec.effects);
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
	): CommandParser<C, R> => {
		const [alias, ...more] = aliases;
		const parsed = command(name, inner, {
			description: described(description, anyBuilt(built.commands)),
			footer: footerMessage(footer),
			usageLine: synopsis,
			...(alias === undefined ? {} : { aliases: [alias, ...more] }),
		});
		const found =
			alias === undefined ? parsed : unoffering(parsed, aliases);
		GROUPS.set(found, built);
		DECLARED.set(found, description);
		// Its members were held to `R` where the spec was given.
		return found as CommandParser<C, R>;
	};

	const group = (spec: GroupSpec<C, R>): CommandParser<C, R> => {
		const commands = standingIn(spec.name, spec.commands);
		const [first, ...rest] = commands;
		if (first === undefined)
			throw new Error(`${spec.name} holds no command`);
		return named(spec, section(COMMANDS_SECTION, or(first, ...rest)), {
			commands,
			screen: spec.screen,
			declared: spec.commands,
			remake: built =>
				group({
					...spec,
					commands: built as readonly CommandParser<C, R>[],
				}),
			footer: spec.footer,
		});
	};

	const operandGroup = <V, D extends C>(
		given: OperandGroupSpec<C, V, D, R>,
	): CommandParser<C, R> => {
		const spec = { ...given, operand: worded(given.operand) };
		const commands = standingIn(spec.name, spec.commands);
		const { alone } = spec;
		if (
			alone !== undefined
			&& !spec.commands.some(member => names(member, alone))
		)
			throw new Error(
				`${spec.name}'s alone, ${alone}, names none of its commands`,
			);
		for (const verb of spec.operand.spareFor ?? [])
			if (
				!spec.commands.some(
					member =>
						(isRoute(member) ? member.name : nameOf(member)) === verb,
				)
			)
				throw new Error(
					`${spec.name}'s spareFor, ${verb}, names none of its commands`,
				);
		const { parser, slot } = operandsOf({ ...spec, commands });
		return named(spec, parser, {
			commands,
			screen: spec.screen as Screen<never> | undefined,
			scope: { spec: spec as unknown as Scope['spec'], slot },
			operand: spec.operand.metavar,
			declared: spec.commands,
			remake: built =>
				operandGroup({
					...spec,
					commands: built as readonly CommandParser<D, R>[],
				}),
			footer: spec.footer,
			operandDescription: spec.operand.description,
		});
	};

	const refusingGroup = (
		manifest: GroupManifest,
		plan: Planner<unknown, C>,
	): CommandParser<C, R> => {
		const { name, description, aliases, operand } = manifest;
		if (operand !== undefined)
			throw new Error(
				`${name} reads an operand, ${operand.metavar}: refusingGroup builds no operand group`,
			);
		const nested = Object.entries(manifest.groups ?? {});
		const [key, misnamed] =
			nested.find(([word, inner]) => word !== inner.name) ?? [];
		if (misnamed !== undefined)
			throw new Error(
				`${name} holds the group ${misnamed.name} under the key ${key}: a manifest keys each group by its name`,
			);
		return group({
			name,
			description: unmarked(description),
			aliases,
			commands: [
				...Object.entries(manifest.leaves).map(([word, about]) =>
					leaf({
						name: word,
						description: unmarked(about),
						effects: {},
						plan:
							(manifest.leavesBuilt?.[word]
							?? about === unmarked(about))
								? plan
								: notBuilt,
					}),
				),
				...nested.map(([, inner]) => refusingGroup(inner, plan)),
			],
		});
	};

	return {
		leaf,
		group,
		operandGroup,
		notBuilt,
		refusingGroup,
		writing,
		replaces: writing('replaces'),
		appends: writing('appends'),
		removes: writing('removes'),
	};
}

/** `members`, each route in place as its stand-in. */
function standingIn<C extends Context>(
	name: string,
	members: readonly Member<C>[],
): CommandParser<C>[] {
	return members.map(member => {
		if (!isRoute(member)) return member;
		assertLoads(member as Route<never>, [name]);
		return standIn(member);
	});
}

/** Plans a stand-in that ran, which routing never lets happen. */
const unloaded = (name: string) => () => {
	throw new Failure(`${name} was not loaded for this run`);
};

/**
 * The command `route` stands for, as help and completion show it: a
 * leaf that takes nothing, unbuilt where its route says so, or a group
 * of `commands`, its members' stand-ins by default, its operand read as
 * any word unless `scope` reads it.
 */
export function standIn<C extends Context>(
	route: Route<C>,
	commands?: readonly CommandParser<C>[],
	scope?: OperandScope<C>,
): CommandParser<C> {
	const { group, operandGroup } = builders<C>();
	const { name, description, aliases = [] } = route;
	if (route.group === undefined) {
		const [alias, ...more] = aliases;
		const stood = command(
			name,
			map(section(FLAGS_SECTION, NO_ARGS), (): Command<C> => ({
				plan: unloaded(name),
			})),
			{
				description: described(description, route.unbuilt !== true),
				footer: NO_FOOTER,
				...(alias === undefined ? {} : { aliases: [alias, ...more] }),
			},
		);
		DECLARED.set(stood, description);
		if (route.unbuilt === true) UNBUILT.add(stood);
		return stood;
	}
	const { operand, footer, members } = route.group;
	const held = commands ?? members.map(member => standIn(member));
	return operand === undefined
		? group({ name, description, footer, aliases, commands: held })
		: operandGroup({
				name,
				description,
				footer,
				aliases,
				commands: held,
				operand: scope?.operand ?? {
					...operand,
					value: string({ metavar: operand.metavar }),
				},
				over: (ctx, typed) =>
					scope === undefined ? ctx : (scope.over(ctx, typed) as C),
			});
}
