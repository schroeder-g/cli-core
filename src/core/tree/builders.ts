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
import { string } from '@optique/core/valueparser';

import { copyOf } from '../../args/copy.ts';
import { doc, nameOf, prose } from '../command.ts';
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
} from '../command.ts';
import {
	assertDeclares,
	assertFlags,
	assertModes,
	declareEffects,
	effectLines,
	writing,
} from '../effects.ts';
import { Failure, Refusal } from '../errors.ts';
import { GROUPS, commandAt, membersOf, namesOf } from './landing.ts';
import type { Built, Scope } from './landing.ts';
import { operandsOf } from './operands.ts';
import { settled } from '../resolve.ts';
import { optionsOf } from './options.ts';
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

/** A group's declaration, as routing and its manifest read it. */
export interface Declared {
	readonly members: readonly Member<never>[];
	readonly remake: Built['remake'];
	readonly footer?: string | readonly string[];
	readonly operand?: OperandManifest;
}

// Unbuilt leaves and stand-ins, which an Optique parser cannot report.
const UNBUILT = new WeakSet<object>();

const TOLERANT = new WeakSet<object>();

/**
 * The suffix help and listings add to the description of an unbuilt
 * command, as {@link isBuilt} judges it.
 */
export const NOT_BUILT_MARK = ' (not built)';

// Each command's description as declared, which the marked one in help
// no longer carries.
const DECLARED = new WeakMap<object, string>();

export const listedAs = (
	description: string,
	built: boolean,
): string => (built ? description : `${description}${NOT_BUILT_MARK}`);

const unmarked = (description: string): string =>
	description.endsWith(NOT_BUILT_MARK)
		? description.slice(0, -NOT_BUILT_MARK.length)
		: description;

const described = (description: string, built: boolean): Message =>
	doc(listedAs(description, built));

export const declaredDescription = (
	parser: object,
): string | undefined => DECLARED.get(parser);

/**
 * Flattens a Message description to text: untyped code may pass one,
 * as a leaf's argument takes.
 */
function worded<O extends { readonly description?: string }>(
	operand: O,
): O {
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
}

const footerMessage = (
	footer: string | readonly string[] | undefined,
): Message =>
	typeof footer === 'string' || !footer
		? (prose(footer) ?? NO_FOOTER)
		: footer.flatMap((line, at) =>
				at === 0 ? [text(line)] : [lineBreak(), text(line)],
			);

export const paragraphs = (
	...parts: readonly (Message | undefined)[]
): Message =>
	parts
		.filter((part): part is Message => !!part && part.length > 0)
		.flatMap((part, at) =>
			at === 0 ? part : [...doc(PARAGRAPH_BREAK), ...part],
		);

// Optique prints the args' footer in place of the command's own, so
// `head` opens that one too.
const opening = <M extends Mode, T>(
	parser: Parser<M, T, unknown>,
	head: Message,
): Parser<M, T, unknown> =>
	Object.defineProperty(copyOf(parser), 'getDocFragments', {
		value: (
			...args: Parameters<Parser<M, T, unknown>['getDocFragments']>
		) => {
			const fragments = parser.getDocFragments(...args);
			return fragments.footer
				? Object.assign(copyOf(fragments), {
						footer: paragraphs(head, fragments.footer),
					})
				: fragments;
		},
	});

/** Shared by every program, so `plan === notBuilt` marks a leaf unbuilt. */
function notBuilt(): never {
	throw new Refusal('not built yet');
}

export const isRoute = <C extends Context>(
	member: Member<C>,
): member is Route<C> => !('parse' in member);

/** Whether `word` is `member`'s name or one of its aliases. */
export const answersTo = (
	member: Member<never>,
	word: string,
): boolean =>
	isRoute(member)
		? member.name === word || (member.aliases ?? []).includes(word)
		: namesOf(member).includes(word);

export function assertLoads(
	route: Route<never>,
	above: readonly string[] = [],
): void {
	if (!route.load && !route.group)
		throw new Error(
			`${[...above, route.name].join(' ')} has nothing to load`,
		);
}

export function declaredOf(parser: object): Declared | undefined {
	const built = GROUPS.get(parser);
	return built
		? {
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
			}
		: undefined;
}

export const scopeOf = (
	parser: object | undefined,
): Scope | undefined =>
	parser ? GROUPS.get(parser)?.scope : undefined;

/**
 * Whether `parser` is built: a leaf not planned by `notBuilt`, or a
 * group with at least one built command. A route's stand-in answers for
 * its route.
 */
// oxlint-disable-next-line four7/function-by-body -- public API: its .d.ts declares a const
export const isBuilt = (parser: CommandParser<never>): boolean => {
	const members = membersOf(parser);
	return members ? anyBuilt(members) : !UNBUILT.has(parser);
};

function anyBuilt(commands: readonly CommandParser<never>[]): boolean {
	return commands.some(isBuilt);
}

export const isTolerant = (parser: object | undefined): boolean =>
	!!parser && TOLERANT.has(parser);

export function screenAt<C extends Context>(
	commands: readonly CommandParser<C>[],
	path: readonly string[],
): Screen<C> | undefined {
	const found = commandAt(commands, path);
	return found
		? (GROUPS.get(found)?.screen as Screen<C> | undefined)
		: undefined;
}

/**
 * Hides `aliases` from completion: Optique suggests them beside the
 * name and has no public option to stop it. Once the name is read the
 * state is an array, so only the words naming the command are held
 * back.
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
 * Bound once per program, so its commands never name the context type.
 * Given `records`, building a leaf that declares any other record
 * throws.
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
		if (spec.effects) {
			assertModes(spec.name, spec.effects);
			assertFlags(spec.name, spec.effects, optionsOf(args.usage).names);
			if (records) assertDeclares(spec.name, spec.effects, records);
		}
		const effects = footerMessage(effectLines(spec.effects ?? {}));
		const planned = map(
			section(FLAGS_SECTION, args),
			(value): Command<C, R> => ({
				plan: async ctx => plan(await settled(value, ctx), ctx),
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
		if (spec.effects) declareEffects(built, spec.effects);
		if (plan === notBuilt) UNBUILT.add(built);
		if (spec.tolerant === true) TOLERANT.add(built);
		return built;
	}

	function named(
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
	): CommandParser<C, R> {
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
	}

	function group(spec: GroupSpec<C, R>): CommandParser<C, R> {
		const commands = standingIn(spec.name, spec.commands);
		const [first, ...rest] = commands;
		if (!first) throw new Error(`${spec.name} holds no command`);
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
	}

	function operandGroup<V, D extends C>(
		given: OperandGroupSpec<C, V, D, R>,
	): CommandParser<C, R> {
		const spec = { ...given, operand: worded(given.operand) };
		const commands = standingIn(spec.name, spec.commands);
		const { alone } = spec;
		if (
			alone !== undefined
			&& !spec.commands.some(member => answersTo(member, alone))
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
			screen: spec.screen,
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
	}

	function refusingGroup(
		manifest: GroupManifest,
		plan: Planner<unknown, C>,
	): CommandParser<C, R> {
		const { name, description, aliases, operand } = manifest;
		if (operand)
			throw new Error(
				`${name} reads an operand, ${operand.metavar}: refusingGroup builds no operand group`,
			);
		const nested = Object.entries(manifest.groups ?? {});
		const [key, misnamed] =
			nested.find(([word, inner]) => word !== inner.name) ?? [];
		if (misnamed)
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
	}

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

function standingIn<C extends Context>(
	name: string,
	members: readonly Member<C>[],
): CommandParser<C>[] {
	return members.map(member => {
		if (!isRoute(member)) return member;
		assertLoads(member, [name]);
		return standIn(member);
	});
}

/**
 * A stand-in's planner: routing loads the real command first, so a call
 * is a bug.
 */
const unloaded = (name: string) => () => {
	throw new Failure(`${name} was not loaded for this run`);
};

/**
 * The command `route` stands for in help and completion. `commands`
 * defaults to its members' stand-ins; without `scope`, the operand
 * reads any word.
 */
export function standIn<C extends Context>(
	route: Route<C>,
	commands?: readonly CommandParser<C>[],
	scope?: OperandScope<C>,
): CommandParser<C> {
	const { group, operandGroup } = builders<C>();
	const { name, description, aliases = [] } = route;
	if (!route.group) {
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
	return operand
		? operandGroup({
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
					scope ? (scope.over(ctx, typed) as C) : ctx,
			})
		: group({ name, description, footer, aliases, commands: held });
}
