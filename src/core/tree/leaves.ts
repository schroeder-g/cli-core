import { formatMessage } from '@optique/core/message';

import {
	declaredDescription,
	declaredOf,
	isBuilt,
	isRoute,
} from './builders.ts';
import { namesOf } from './landing.ts';
import { nameOf } from '../command.ts';
import type { Context, Member, Route } from '../command.ts';
import { shellWord } from '../plan.ts';

const NO_FILLS: ReadonlyMap<string, string> = new Map();

export interface Leaf {
	readonly path: readonly string[];
	readonly names: readonly string[];
	/** Each group on its path: its name, then its aliases. */
	readonly groups: readonly (readonly string[])[];
	readonly operands: readonly {
		/** The path to the operand's group. */
		readonly group: readonly string[];
		readonly metavar: string;
	}[];
	readonly description: string;
	readonly built: boolean;
}

type Sites = Leaf['operands'];

// What a parser no builder here made lists itself as.
const listed = (
	parser: Exclude<Member<never>, Route<never>>,
): string => {
	const { fragments } = parser.getDocFragments({ kind: 'unavailable' });
	for (const fragment of fragments)
		if (fragment.type === 'entry')
			return formatMessage(fragment.description ?? [], {
				colors: false,
				quotes: false,
			});
	return '';
};

/** Where a walk stands: the groups it came through, and their operands. */
interface Above {
	readonly path: readonly string[];
	readonly groups: Leaf['groups'];
	readonly sites: Sites;
}

const TOP: Above = { path: [], groups: [], sites: [] };

/** `above`, then the group `names` name, with the operand it takes. */
const within = (
	above: Above,
	names: readonly string[],
	operand: { readonly metavar: string } | undefined,
): Above => {
	const path = [...above.path, names[0] ?? ''];
	return {
		path,
		groups: [...above.groups, names],
		sites:
			operand === undefined
				? above.sites
				: [...above.sites, { group: path, metavar: operand.metavar }],
	};
};

const routed = (route: Route<never>, above: Above): Leaf[] => {
	const names = [route.name, ...(route.aliases ?? [])];
	if (route.group === undefined)
		return [
			{
				path: [...above.path, route.name],
				names,
				groups: above.groups,
				operands: above.sites,
				description: route.description,
				built: route.unbuilt !== true,
			},
		];
	const { operand, members } = route.group;
	const inside = within(above, names, operand);
	return members.flatMap(member => routed(member, inside));
};

const under = (member: Member<never>, above: Above): Leaf[] => {
	if (isRoute(member)) return routed(member, above);
	const names = namesOf(member);
	// A parser that names no command, a root's hidden argument say, is
	// reached by no words: nothing spells it.
	if (names.length === 0) return [];
	const declared = declaredOf(member);
	if (declared === undefined)
		return [
			{
				path: [...above.path, nameOf(member)],
				names,
				groups: above.groups,
				operands: above.sites,
				description: declaredDescription(member) ?? listed(member),
				built: isBuilt(member),
			},
		];
	const inside = within(above, names, declared.operand);
	return declared.members.flatMap(inner => under(inner, inside));
};

/**
 * Every leaf under `members`, in the tree's order, a member that names
 * no command left out; loads no route.
 */
export function leavesOf<C extends Context>(
	members: readonly Member<C>[],
): Leaf[] {
	return members.flatMap(member => under(member as Member<never>, TOP));
}

/**
 * A leaf's command line after `program`. An operand is its fill, keyed
 * by its group's path joined by a space, else an unquoted `<METAVAR>`.
 */
export function spelled(
	program: string,
	{ path, operands }: Pick<Leaf, 'path' | 'operands'>,
	fills: ReadonlyMap<string, string> = NO_FILLS,
	rest: readonly string[] = [],
): string {
	const words = [program];
	for (const [at, name] of path.entries()) {
		words.push(name);
		const site = operands.find(({ group }) => group.length === at + 1);
		if (site === undefined) continue;
		const fill = fills.get(site.group.join(' '));
		words.push(
			fill === undefined ? `<${site.metavar}>` : shellWord(fill),
		);
	}
	return [...words, ...rest.map(shellWord)].join(' ');
}

/** Whether `leaf` is the command at `path` or one below it. */
export const isWithin = (
	leaf: Pick<Leaf, 'path'>,
	path: readonly string[],
): boolean => path.every((name, at) => leaf.path[at] === name);

export const isUnder = (
	leaf: Pick<Leaf, 'path'>,
	group: readonly string[],
): boolean => leaf.path.length > group.length && isWithin(leaf, group);
