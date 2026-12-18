import {
	assertLoads,
	declaredOf,
	isRoute,
	names,
	listedAs,
	standIn,
} from './builders.ts';
import { nameOf } from '../command.ts';
import type {
	Awaitable,
	CommandParser,
	Context,
	GroupManifest,
	Member,
	Route,
} from '../command.ts';
import { messageOf } from '../errors.ts';
import { leavesOf } from './leaves.ts';
import { log } from '../logging.ts';

/**
 * What a run asks of the commands its words name: to run one, its help,
 * its completions, the builder at it, or their description.
 */
export type Purpose =
	| 'run'
	| 'help'
	| 'complete'
	| 'builder'
	| 'describe';

/**
 * What a purpose loads of a routed group beyond the member its words
 * name.
 */
interface Loads {
	/** Every command under the words, named or not. */
	readonly all: boolean;
	/** A group the words end at. */
	readonly ended: boolean;
	/** A group that reads an operand, which its manifest cannot parse. */
	readonly operand: boolean;
}

const LOADS: Readonly<Record<Purpose, Loads>> = {
	run: { all: false, ended: true, operand: true },
	help: { all: false, ended: false, operand: false },
	complete: { all: false, ended: false, operand: true },
	builder: { all: true, ended: true, operand: true },
	describe: { all: true, ended: true, operand: true },
};

/** Where a walk is: the purpose it loads for, and the words read so far. */
interface Walk {
	readonly purpose: Purpose;
	readonly above: readonly string[];
	/** What the run's walks loaded, by loader, so each loads once a run. */
	readonly loads?: Map<() => unknown, Promise<unknown>>;
}

/** What `load` answers, loaded once for every walk of `walk`'s run. */
const once = <T>(
	{ loads }: Walk,
	load: () => Awaitable<T>,
): Promise<T> => {
	const held = loads?.get(load) as Promise<T> | undefined;
	if (held !== undefined) return held;
	const loaded = Promise.resolve().then(load);
	loads?.set(load, loaded);
	return loaded;
};

const builtUnder = (route: Route<never>): boolean =>
	leavesOf([route]).some(({ built }) => built);

const listed = (route: Route<never>): string =>
	listedAs(route.description, builtUnder(route));

/** `route`'s manifest, its nested groups' included. */
function manifestOf(route: Route<never>): GroupManifest | undefined {
	if (route.group === undefined) return undefined;
	const { members, operand } = route.group;
	const groups = members.flatMap(member => {
		const nested = manifestOf(member);
		return nested === undefined ? [] : [[member.name, nested] as const];
	});
	return {
		name: route.name,
		description: listed(route),
		built: builtUnder(route),
		...(route.aliases === undefined ? {} : { aliases: route.aliases }),
		leaves: Object.fromEntries(
			members.map(member => [member.name, listed(member)]),
		),
		leavesBuilt: Object.fromEntries(
			members.map(member => [member.name, builtUnder(member)]),
		),
		...(operand === undefined ? {} : { operand }),
		...(groups.length === 0
			? {}
			: { groups: Object.fromEntries(groups) }),
	};
}

/**
 * The manifest of the group `path` names among `routes`, by names or
 * aliases, its nested groups and operand included; none for a path
 * that is empty, names nothing or ends on a leaf.
 */
export function manifestAt(
	routes: readonly Route<never>[],
	path: readonly string[],
): GroupManifest | undefined {
	let members = routes;
	let found: Route<never> | undefined;
	for (const word of path) {
		found = members.find(member => names(member, word));
		if (found === undefined) return undefined;
		members = found.group?.members ?? [];
	}
	return found === undefined ? undefined : manifestOf(found);
}

/** Throws unless every route among `members` loads something. */
export const assertRoutes = (
	members: readonly Member<never>[],
): void => {
	for (const member of members)
		if (isRoute(member)) assertLoads(member);
};

/**
 * The words from a group's member on: past its operand, typed or
 * quoted by `--`, unless a member's name comes first, and past a `--`
 * where the group reads no operand.
 */
const pastOperand = (
	operand: boolean,
	members: readonly Member<never>[],
	words: readonly string[],
): readonly string[] => {
	const [first] = words;
	if (first === undefined || members.some(m => names(m, first)))
		return words;
	if (first === '--') return words.slice(operand ? 2 : 1);
	return operand ? words.slice(1) : words;
};

const loading = async <C extends Context>(
	walk: Walk,
	load: () => CommandParser<C> | Promise<CommandParser<C>>,
): Promise<CommandParser<C>> => {
	const command = walk.above.join(' ');
	log.debug('loading {command}', { command });
	if (!LOADS[walk.purpose].all) return once(walk, load);
	// Such a walk loads routes its words never named, so it names each:
	// on the error thrown, which keeps its class, its cause and its code.
	try {
		return await once(walk, load);
	} catch (thrown) {
		const named = `${command} does not load: `;
		if (!(thrown instanceof Error))
			throw new Error(`${named}${messageOf(thrown)}`, {
				cause: thrown,
			});
		if (!thrown.message.startsWith(named))
			thrown.message = `${named}${thrown.message}`;
		throw thrown;
	}
};

/** Whether a route stands on `path` among `members`, at any depth. */
export function isRouted<C extends Context>(
	members: readonly Member<C>[],
	path: readonly string[],
): boolean {
	let under: readonly Member<C>[] = members;
	for (const word of path) {
		const member = under.find(each =>
			names(each as Member<never>, word),
		);
		if (member === undefined) return false;
		if (isRoute(member)) return true;
		under = (declaredOf(member)?.members ?? []) as readonly Member<C>[];
	}
	return false;
}

/** What `route` loads: its group's whole, or its command. */
const loadedBy = <C extends Context>(route: Route<C>, walk: Walk) => {
	const load = route.group?.whole ?? route.load;
	if (load === undefined)
		throw new Error(`${route.name} loads nothing`);
	return loading(walk, load);
};

/** `parser` with every route under it loaded, at any depth. */
async function everything<C extends Context>(
	member: Member<C>,
	walk: Walk,
): Promise<CommandParser<C>> {
	const name = isRoute(member) ? member.name : nameOf(member);
	const into = { ...walk, above: [...walk.above, name] };
	const parser = isRoute(member)
		? await loadedBy(member, into)
		: member;
	const declared = declaredOf(parser);
	if (declared === undefined) return parser;
	const members = await Promise.all(
		(declared.members as readonly Member<C>[]).map(inner =>
			everything(inner, into),
		),
	);
	return remade(parser, members);
}

/** `parser`, remade over `members` where any differs from its own. */
const remade = <C extends Context>(
	parser: CommandParser<C>,
	members: readonly CommandParser<C>[],
): CommandParser<C> => {
	const declared = declaredOf(parser);
	const own = declared?.members ?? [];
	return declared === undefined
		|| members.every((member, at) => member === own[at])
		? parser
		: (declared.remake(members) as CommandParser<C>);
};

/**
 * `members` for a run of `words`: the member they name loaded and
 * walked into, every other route a stand-in; the builder at them, and
 * a description, loads every command under them.
 */
export function routed<C extends Context>(
	members: readonly Member<C>[],
	read: readonly string[],
	walk: Walk,
	operand = false,
): Promise<CommandParser<C>[]> {
	const words = pastOperand(operand, members, read);
	const [word] = words;
	if (word === undefined && LOADS[walk.purpose].all)
		return Promise.all(members.map(member => everything(member, walk)));
	return Promise.all(
		members.map(async member => {
			if (word === undefined || !names(member, word))
				return isRoute(member) ? standIn(member) : member;
			const into = {
				...walk,
				above: [
					...walk.above,
					isRoute(member) ? member.name : nameOf(member),
				],
			};
			return isRoute(member)
				? reached(member, words.slice(1), into)
				: walked(member, words.slice(1), into);
		}),
	);
}

/** `parser`, the member `words` name under it routed in turn. */
async function walked<C extends Context>(
	parser: CommandParser<C>,
	words: readonly string[],
	walk: Walk,
): Promise<CommandParser<C>> {
	const declared = declaredOf(parser);
	if (declared === undefined) return parser;
	const members = declared.members as readonly Member<C>[];
	return remade(
		parser,
		await routed(members, words, walk, declared.operand !== undefined),
	);
}

/**
 * The command `route` is for a run of `words` past its name: loaded
 * where the run needs it, its stand-in where its manifest answers.
 */
async function reached<C extends Context>(
	route: Route<C>,
	words: readonly string[],
	walk: Walk,
): Promise<CommandParser<C>> {
	const { group } = route;
	if (group === undefined)
		return walked(await loadedBy(route, walk), words, walk);
	const after = pastOperand(
		group.operand !== undefined,
		group.members,
		words,
	);
	const [word] = after;
	const member =
		word === undefined
			? undefined
			: group.members.find(inner => names(inner, word));
	const loads = LOADS[walk.purpose];
	const whole =
		loads.all
		|| (word === undefined && loads.ended)
		|| (group.operand !== undefined
			&& group.scope === undefined
			&& loads.operand)
		|| (member !== undefined
			&& member.load === undefined
			&& member.group === undefined);
	if (whole) return walked(await loadedBy(route, walk), words, walk);
	const scope =
		loads.operand && group.scope !== undefined
			? await once(walk, group.scope)
			: undefined;
	return standIn(
		route,
		member === undefined
			? undefined
			: await routed(
					group.members,
					words,
					walk,
					group.operand !== undefined,
				),
		scope,
	);
}
