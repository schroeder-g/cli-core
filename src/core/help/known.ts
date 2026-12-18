import { Readable } from 'node:stream';

import { scopeOf } from '../tree/builders.ts';
import { commandAt, membersOf, namesOf } from '../tree/landing.ts';
import type { Landing } from '../tree/landing.ts';
import type { CommandParser, Context } from '../command.ts';
import { Refusal } from '../errors.ts';
import { siteKey } from './spelling.ts';
import type { Known } from './spelling.ts';
import type { Loaded } from '../tree/whole.ts';

const LEFT_OUT = { word: undefined, value: undefined };

/** A `fill` only spells: what it asks is refused, and it reads no input. */
const ASKS_NOTHING: Pick<Context, 'prompt' | 'stdin'> = {
	prompt: () => Promise.reject(new Refusal('A fill asks nothing.')),
	stdin: Readable.from([]),
};

export const verbsAt = <C extends Context>(
	commands: readonly CommandParser<C>[],
	group: readonly string[] | undefined,
): string[] => {
	const parser = group ? commandAt(commands, group) : undefined;
	return parser
		? (membersOf(parser) ?? []).flatMap(member =>
				namesOf(member as CommandParser<never>),
			)
		: [];
};

/** What a run's refusal spells its operands from. */
export interface Spelt<C extends Context> {
	readonly load: (
		argv: readonly string[],
		onTerminal: boolean,
	) => Promise<Loaded<C>>;
	readonly tree: Loaded<C>;
	readonly landed: Landing<C>;
	/** Called only for a `fill`, never where none is declared. */
	readonly context: () => C;
}

/**
 * The context an operand's `fill` gets: scoped by each operand group
 * above `site`, over the word the run typed there, else the one that
 * group's fill answered, else with the operand left out, as it is for a
 * word that does not parse. No `resolve` runs.
 */
async function scopedFor(
	commands: readonly CommandParser<never>[],
	site: readonly string[],
	words: ReadonlyMap<string, string>,
	base: Context,
): Promise<Context> {
	let scoped = base;
	for (const depth of site.keys()) {
		if (depth === 0) continue;
		const above = site.slice(0, depth);
		const spec = scopeOf(commandAt(commands, above))?.spec;
		if (!spec) continue;
		const word = words.get(siteKey(above));
		const parsed =
			word === undefined
				? undefined
				: await spec.operand.value.parse(word);
		scoped = spec.over(
			scoped,
			parsed?.success === true
				? { word, value: parsed.value }
				: LEFT_OUT,
		);
	}
	return scoped;
}

/**
 * The verbs and `fill` answer of each operand group at `sites`, which
 * come outermost first so each fill is scoped by the answers above it;
 * a fill's `Refusal` answers nothing. A group under the run's landed
 * command is read from the run's tree, any other from one `load` of its
 * deepest site.
 */
export async function knownAt<C extends Context>(
	{ load, tree, landed, context }: Spelt<C>,
	sites: readonly (readonly string[])[],
	typed: ReadonlyMap<string, string>,
): Promise<Map<string, Known>> {
	const known = new Map<string, Known>();
	const words = new Map(typed);
	const trees = new Map([[landed.path[0], tree.commands]]);
	let base: Context | undefined;
	for (const site of sites) {
		const [top] = site;
		let commands = trees.get(top);
		if (!commands) {
			const deepest = sites.findLast(other => other[0] === top) ?? site;
			({ commands } = await load(deepest, false));
			trees.set(top, commands);
		}
		const parser = commandAt(commands, site);
		const fill = scopeOf(parser)?.spec.operand.fill;
		const held = commands as readonly CommandParser<never>[];
		const answer = fill
			? await (async () => {
					base ??= { ...context(), ...ASKS_NOTHING };
					return fill(await scopedFor(held, site, words, base));
				})().catch((error: unknown): undefined => {
					if (!(error instanceof Refusal)) throw error;
					return;
				})
			: undefined;
		if (answer !== undefined) words.set(siteKey(site), answer);
		known.set(siteKey(site), {
			fill: answer,
			verbs: verbsAt(commands, site),
		});
	}
	return known;
}
