import { formatMessage } from '@optique/core/message';

import { declaredOf, isBuilt, isRoute, namesOf } from './builders.ts';
import { nameOf } from './command.ts';
import type { Context, Member, Route } from './command.ts';
import { shellWord } from './plan.ts';

const NO_FILLS: ReadonlyMap<string, string> = new Map();

/** What a listing puts after the description of a command not built. */
const NOT_BUILT_MARK = ' (not built)';

/** A leaf of a program's tree, as the walk of its commands finds it. */
export interface Leaf {
	/** The names of the commands that lead to it, its own last. */
	readonly path: readonly string[];
	/** Every word that names it: its name, then its aliases. */
	readonly names: readonly string[];
	/** Each operand group's operand its path passes, outermost first. */
	readonly operands: readonly {
		/** The path to the operand's group. */
		readonly group: readonly string[];
		readonly metavar: string;
	}[];
	readonly description: string;
	/** Whether it is built: planned by anything but `notBuilt`. */
	readonly built: boolean;
}

type Sites = Leaf['operands'];

/** A built command's description as its group's help page lists it. */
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

/**
 * A built command's description as a route holds one: the listing's,
 * less the mark it carries where the command is not built, which
 * `built` alone answers.
 */
const descriptionOf = (
	parser: Exclude<Member<never>, Route<never>>,
): string => {
	const text = listed(parser);
	return !isBuilt(parser) && text.endsWith(NOT_BUILT_MARK)
		? text.slice(0, -NOT_BUILT_MARK.length)
		: text;
};

/** The leaves a route holds, read from the route alone. */
const routed = (
	route: Route<never>,
	above: readonly string[],
	sites: Sites,
): Leaf[] => {
	const path = [...above, route.name];
	if (route.group === undefined)
		return [
			{
				path,
				names: [route.name, ...(route.aliases ?? [])],
				operands: sites,
				description: route.description,
				// A route records only that it is not built.
				built: !('unbuilt' in route && route.unbuilt === true),
			},
		];
	const { operand, members } = route.group;
	const within =
		operand === undefined
			? sites
			: [...sites, { group: path, metavar: operand.metavar }];
	return members.flatMap(member => routed(member, path, within));
};

/** The leaves at and under `member`, a route read and never loaded. */
const under = (
	member: Member<never>,
	above: readonly string[],
	sites: Sites,
): Leaf[] => {
	if (isRoute(member)) return routed(member, above, sites);
	const names = namesOf(member);
	const path = [...above, nameOf(member)];
	const declared = declaredOf(member);
	if (declared === undefined)
		return [
			{
				path,
				names,
				operands: sites,
				description: descriptionOf(member),
				built: isBuilt(member),
			},
		];
	const within =
		declared.operand === undefined
			? sites
			: [...sites, { group: path, metavar: declared.operand.metavar }];
	return declared.members.flatMap(inner => under(inner, path, within));
};

/**
 * Every leaf under `members`, in the tree's order, through each group
 * and each operand group, with the operands its path passes. It loads
 * nothing: a route is read as it stands.
 */
export function leavesOf<C extends Context>(
	members: readonly Member<C>[],
): Leaf[] {
	return members.flatMap(member =>
		under(member as Member<never>, [], []),
	);
}

/**
 * A leaf's full spelling after `program`, the program's name or the
 * words that open the line: each command of its path, each operand
 * after its group as the fill `fills` holds under the group's path
 * joined by a space, else as `<METAVAR>`, then `rest`. A fill and each
 * word of `rest` are quoted as a shell takes them; a `<METAVAR>` is
 * not, and stands for a value to supply before the line runs.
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
