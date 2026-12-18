import type { RunOptions } from '@optique/run';

import { knownAt, verbsAt } from './known.ts';
import type { Spelt } from './known.ts';
import { parseError, searchLine, usageLine } from './page.ts';
import { reported, writeUsageError } from './report.ts';
import type { LineWriters, RefusalHooks } from './report.ts';
import { unexpected } from './operand-help.ts';
import { leafOf } from '../routing/json.ts';
import type { RefusalReport, Said } from '../spec.ts';
import type { GlobalsReading } from '../tree/globals.ts';
import {
	HELP_FLAGS,
	isGlobal,
	isKept,
	valuedOptions,
	VERSION_OPTION,
} from '../argv.ts';
import { commandAt, membersOf } from '../tree/landing.ts';
import type { Landing } from '../tree/landing.ts';
import type { Context } from '../command.ts';
import { Refusal, UsageError } from '../errors.ts';
import { REFUSED } from '../exit.ts';
import { landedAt } from '../landed.ts';
import { leavesOf } from '../tree/leaves.ts';
import { goesBefore } from '../tree/operands.ts';
import { refusalOf, siteKey } from './spelling.ts';
import { optionsOf, wordsTaken } from '../tree/options.ts';
import type { RefusedRun } from './spelling.ts';
import type { Options } from '../tree/options.ts';
import { isRouted } from '../tree/routes.ts';
import type { Loaded, Whole } from '../tree/whole.ts';

// `--version` is read ahead of the first command word alone, so it is
// spelled only for an option typed there that the root does not take.
const mistypesRoot = <C extends Context>(
	{ globals }: Said<C>,
	argv: readonly string[],
	[first]: readonly number[],
): boolean =>
	argv
		.slice(0, first)
		.some(token => token.startsWith('-') && !isGlobal(token, globals));

/** What a refused run is spelled from: the spec, and the builder's leaf. */
export interface Refusing<C extends Context> {
	readonly spec: Said<C>;
	readonly builderLeaf: string;
	readonly globals: Pick<GlobalsReading, 'usage'>;
}

/** What a refusal is spelled from, and what reports it. */
export interface Reporting<C extends Context, S>
	extends Refusing<C>, RefusalHooks<S> {
	readonly spec: Said<C> & RefusalHooks<S>['spec'];
}

export function refusedRun<C extends Context>(
	{ spec, builderLeaf, globals: { usage: globals } }: Refusing<C>,
	{ program: { usage }, commands }: Pick<Whole, 'program' | 'commands'>,
	argv: readonly string[],
	landed: Landing<never>,
): RefusedRun | undefined {
	const valued = valuedOptions(usage);
	const stands = landedAt(argv, valued);
	if (isKept(argv[stands[0] ?? -1], builderLeaf)) return undefined;
	const leaf = leafOf(landed);
	const read = new Map<string, Options>();
	const also = [
		...HELP_FLAGS,
		...(spec.version !== undefined && mistypesRoot(spec, argv, stands)
			? [VERSION_OPTION]
			: []),
	];
	return {
		program: spec.name,
		leaves: leavesOf(spec.commands),
		argv,
		valued,
		stands,
		landing: landed,
		// Past its name: a leaf's usage opens on the command itself.
		leaf:
			leaf === undefined
				? undefined
				: { words: wordsTaken(leaf.usage.slice(1)) },
		verbs: verbsAt(commands, landed.operands.at(-1)?.group),
		options: path => {
			const key = siteKey(path);
			const at = commandAt(commands, path);
			const own =
				at === undefined || membersOf(at) !== undefined
					? undefined
					: at.usage;
			const found =
				read.get(key)
				?? optionsOf(
					[...(own ?? []), ...globals],
					also,
					// A routed leaf may be its stand-in, which reads nothing.
					own !== undefined && !isRouted(spec.commands, path),
				);
			read.set(key, found);
			return found;
		},
	};
}

export type Misused<C extends Context> = (
	tree: Loaded<C>,
	opened: readonly string[],
	refusal: Pick<RefusalReport, 'message' | 'detail' | 'try'>,
	shown?: string,
) => Promise<void>;

interface UsageRefusals<C extends Context> {
	readonly misused: Misused<C>;
	readonly unparsed: (
		tree: Loaded<C>,
		opened: readonly string[],
		landed: Landing<C>,
	) => (message: string, shown: string) => Promise<void>;
	readonly displaced: (
		tree: Loaded<C>,
		opened: readonly string[],
		landed: Landing<C>,
	) => Promise<number | undefined>;
	readonly refusedUsage: (
		tree: Loaded<C>,
		opened: readonly string[],
	) => (error: unknown) => Promise<number>;
}

/**
 * What a run's usage refusals read: a refusal's sources, and the
 * loader.
 */
interface Misusing<C extends Context, S> extends Reporting<C, S> {
	readonly load: Spelt<C>['load'];
}

export function usageRefusals<C extends Context, S>(
	compiled: Misusing<C, S>,
	argv: readonly string[],
	options: RunOptions,
	write: LineWriters,
	json: () => boolean,
	context: () => C,
): UsageRefusals<C> {
	const misused: Misused<C> = async (tree, opened, refusal, shown) => {
		const { message, detail, try: spellings } = refusal;
		await usageLine(options, tree, opened, write.err);
		if (shown === undefined) writeUsageError(refusal, write.err);
		else write.err(shown);
		reported(
			{ spec: compiled.spec, run: compiled.run, json: json(), write },
			{ message, detail, try: spellings, code: REFUSED, usage: true },
			refusal instanceof Refusal ? refusal : undefined,
		);
	};

	/**
	 * `spellings` written, each operand the run left out filled that can
	 * be.
	 */
	const written = async (
		tree: Loaded<C>,
		landed: Landing<C>,
		{ wrong, spellings }: ReturnType<typeof refusalOf>,
	) => {
		const sites = new Map(
			spellings
				.flatMap(({ sites: passed }) => passed)
				.toSorted((a, b) => a.length - b.length)
				.map(group => [siteKey(group), group]),
		);
		const typed = new Map(
			landed.operands.flatMap(({ group, word }) =>
				word === undefined
				|| (wrong?.kind === 'verb' && wrong.site.group === group)
					? []
					: [[siteKey(group), word] as const],
			),
		);
		const known = await knownAt(
			{ load: compiled.load, tree, landed, context },
			[...sites.values()],
			typed,
		);
		return spellings.map(({ spell }) => spell(known));
	};

	return {
		misused,
		unparsed: (tree, opened, landed) => async (message, shown) => {
			const run = refusedRun(compiled, tree, argv, landed);
			if (run === undefined)
				return misused(tree, opened, { message, detail: [] }, shown);
			const read = refusalOf(run);
			const refusal = {
				message,
				detail: [],
				try: await written(tree, landed, read),
			};
			await (read.wrong?.kind === 'operand'
				? misused(tree, opened, {
						...refusal,
						message: goesBefore(read.wrong.site.metavar),
					})
				: misused(tree, opened, refusal, shown));
			const find = searchLine(compiled.spec);
			if (
				find !== undefined
				&& refusal.try.length === 0
				&& run.leaf === undefined
				&& run.stands[landed.read] !== undefined
			)
				write.err(find);
		},
		displaced: async (tree, opened, landed) => {
			if (
				landed.operands.at(-1)?.word === undefined
				|| leafOf(landed) !== undefined
			)
				return;
			const run = refusedRun(compiled, tree, argv, landed);
			const read = run === undefined ? undefined : refusalOf(run);
			if (read?.wrong?.kind !== 'verb') return;
			const error = unexpected(options, read.wrong.site.word);
			await misused(
				tree,
				opened,
				{
					message: parseError([error]),
					detail: [],
					try: await written(tree, landed, read),
				},
				error,
			);
			return REFUSED;
		},
		refusedUsage: (tree, opened) => async error => {
			if (!(error instanceof UsageError)) throw error;
			await misused(tree, opened, error);
			return error.exitCode;
		},
	};
}
