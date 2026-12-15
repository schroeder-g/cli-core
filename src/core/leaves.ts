import { formatMessage } from '@optique/core/message';

import { declaredOf, isBuilt, isRoute, namesOf } from './builders.ts';
import { nameOf } from './command.ts';
import type { Context, Member, Route } from './command.ts';
import { shellWord } from './plan.ts';

const NO_FILLS: ReadonlyMap<string, string> = new Map();

/** Mirrors the mark a listing appends to a command not built. */
const NOT_BUILT_MARK = ' (not built)';

export interface Leaf {
	readonly path: readonly string[];
	readonly names: readonly string[];
	readonly operands: readonly {
		/** The path to the operand's group. */
		readonly group: readonly string[];
		readonly metavar: string;
	}[];
	readonly description: string;
	readonly built: boolean;
}

type Sites = Leaf['operands'];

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

/** The listed description less the not-built mark, as a route holds it. */
const descriptionOf = (
	parser: Exclude<Member<never>, Route<never>>,
): string => {
	const text = listed(parser);
	return !isBuilt(parser) && text.endsWith(NOT_BUILT_MARK)
		? text.slice(0, -NOT_BUILT_MARK.length)
		: text;
};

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

/** Every leaf under `members`, in the tree's order; loads no route. */
export function leavesOf<C extends Context>(
	members: readonly Member<C>[],
): Leaf[] {
	return members.flatMap(member =>
		under(member as Member<never>, [], []),
	);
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
