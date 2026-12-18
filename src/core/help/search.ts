import { refused } from './report.ts';
import type { LineWriters } from './report.ts';
import { refusedRun } from './usage.ts';
import type { Refusing, Reporting } from './usage.ts';
import { HELP_ASIDES } from './words.ts';
import { flagsAll, flagsJson, leafOf } from '../routing/json.ts';
import { helpWords } from '../routing/purpose.ts';
import { ALL_OPTION, flagsHelp, HELP } from '../argv.ts';
import type { Reading } from '../argv.ts';
import { landing } from '../tree/landing.ts';
import type { CommandParser, Context } from '../command.ts';
import {
	declaredRecords,
	described,
	leafLines,
	matching,
} from './describe.ts';
import type { Whole } from './describe.ts';
import { Refusal } from '../errors.ts';
import { leavesOf, spelled, isWithin } from '../tree/leaves.ts';
import type { Leaf } from '../tree/leaves.ts';
import { commandsNear, siteKey } from './spelling.ts';
import { isRootWord } from '../routing/fallback.ts';
import { unquotedOf } from '../routing/routed.ts';
import type { Loaded } from '../tree/whole.ts';

const leavesUnder = (
	{ commands }: Whole,
	path: readonly string[],
): Leaf[] => leavesOf(commands).filter(leaf => isWithin(leaf, path));

/**
 * The commands near what `words` name, each spelled whole with the
 * words after it where they reach a leaf. No word typed is printed: an
 * operand is its metavar.
 */
const nearSpellings = <C extends Context>(
	compiled: Refusing<C>,
	tree: Whole,
	words: readonly string[],
): string[] => {
	const { commands } = tree;
	const landed = landing(commands, words);
	const run = refusedRun(compiled, tree, words, landed);
	if (run === undefined) return [];
	const leaves = leavesOf(commands);
	const after = words.slice(landed.read + 1);
	const lines = commandsNear(run).map(near => {
		const asked = [...near.path, ...after];
		const reached = landing(commands, asked);
		const leaf =
			reached.read === asked.length
				? leaves.find(
						({ path }) => siteKey(path) === siteKey(reached.path),
					)
				: undefined;
		return spelled(compiled.spec.name, leaf ?? near);
	});
	return [...new Set(lines)];
};

/** What a search reads: a refusal's sources, and the whole tree. */
interface Searching<C extends Context, S> extends Reporting<C, S> {
	readonly searched: () => Promise<
		Whole & { readonly unloaded: string[] }
	>;
}

/** What help reads past a search: the top-level commands, and the tree. */
interface Helping<C extends Context, S> extends Searching<C, S> {
	readonly commands: readonly CommandParser<C>[];
	readonly whole: (
		words?: readonly string[],
		argv?: readonly string[],
	) => Promise<Whole>;
}

/**
 * What `help <word>…` finds and `help --all` lists, as JSON or one line
 * a leaf. The text reads no leaf's page, so it runs no default.
 */
async function found<C extends Context, S>(
	compiled: Searching<C, S>,
	words: readonly string[],
	json: boolean,
	write: LineWriters,
): Promise<number> {
	const { spec, searched } = compiled;
	const tree = await searched();
	for (const command of tree.unloaded)
		write.err(`${spec.name}: ${command} does not load`);
	const leaves =
		words.length === 0
			? leavesOf(tree.commands)
			: matching(tree.commands, words);
	if (leaves.length === 0) {
		const records = declaredRecords(tree.commands);
		const none = new Refusal(`no command matches ${words.join(' ')}`, {
			detail:
				records.length === 0
					? []
					: [
							`Records a command reads or writes: ${records.join(', ')}`,
						],
			try: [
				...nearSpellings(compiled, tree, words),
				`${spec.name} ${HELP} ${ALL_OPTION}`,
			],
		});
		// The search is cli-core's own, so its JSON needs no declared --json.
		if (json)
			return refused(none, {
				spec,
				run: compiled.run,
				json: true,
				write,
			});
		throw none;
	}
	if (json) write.out(JSON.stringify(await described(tree, leaves)));
	else for (const line of leafLines(spec.name, leaves)) write.out(line);
	return 0;
}

/**
 * What help answers ahead of Optique's page: the leaves under a command
 * path, as JSON or one line each, or those its words find. None, and
 * nothing loaded, for any other argv.
 */
export async function helped<C extends Context, S>(
	compiled: Helping<C, S>,
	argv: readonly string[],
	{ commands }: Loaded<C>,
	{ read, valued }: Reading,
	write: LineWriters,
): Promise<number | undefined> {
	const { spec, whole } = compiled;
	// A `--` that quotes an operand ends no options: one past it counts.
	const options = unquotedOf(commands, read, argv);
	const json = flagsJson(options, valued);
	const words = helpWords(read, argv, HELP_ASIDES);
	if (words === undefined) {
		if (!json || !flagsHelp(options, valued)) return undefined;
		const stood = read.landed(argv);
		const tree = await whole(stood);
		const landed = landing(tree.commands, stood);
		if (landed.read < stood.length && leafOf(landed) === undefined)
			return undefined;
		write.out(
			JSON.stringify(
				await described(tree, leavesUnder(tree, landed.path)),
			),
		);
		return 0;
	}
	const [first] = words;
	if (first !== undefined && !isRootWord<C>(compiled, first))
		return found(compiled, words, json, write);
	const all = flagsAll(argv, valued);
	if (!json && !all) return undefined;
	if (first === undefined && !json)
		return found(compiled, [], json, write);
	const tree = await whole(words, argv);
	const landed = landing(tree.commands, words);
	if (landed.read < words.length) return undefined;
	const under = leavesUnder(tree, landed.path);
	if (json) write.out(JSON.stringify(await described(tree, under)));
	else for (const line of leafLines(spec.name, under)) write.out(line);
	return 0;
}
