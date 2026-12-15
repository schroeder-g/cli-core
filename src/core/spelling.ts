import type { Usage, UsageTerm } from '@optique/core/usage';

import type { LandedOperand, Landing } from './builders.ts';
import { OPTIONS_END } from './landed.ts';
import { spelled } from './leaves.ts';
import type { Leaf } from './leaves.ts';
import { shellWord } from './plan.ts';

const MAX_EDITS = 2;

const MAX_EDIT_SHARE = 0.5;

const PARAGRAPH_BREAK = '\n\n';

const ESCAPE = '\u001b';

/** Optique's own wording: the one place its printed text is read. */
const HINT = new RegExp(
	String.raw`^(?:${ESCAPE}\[[\d;]*m)*Did you mean `,
);

const VALUE_SIGN = '=';

type Fills = ReadonlyMap<string, string>;

const NO_FILLS: Fills = new Map();

/** An option whose name or metavar holds one has a value never shown. */
export const SECRET_NAME = /password|passphrase|secret|token/i;

/** Optimal string alignment: adjacent characters swapped are one edit. */
function edits(a: string, b: string): number {
	const rows = Array.from({ length: a.length + 1 }, (_, i) =>
		Array.from({ length: b.length + 1 }, (_, j) =>
			i === 0 ? j : j === 0 ? i : 0,
		),
	);

	const at = (i: number, j: number) => rows[i]?.[j] ?? 0;

	for (let i = 1; i <= a.length; i++)
		for (let j = 1; j <= b.length; j++) {
			const same = a[i - 1] === b[j - 1];
			const swapped =
				i > 1
				&& j > 1
				&& a[i - 1] === b[j - 2]
				&& a[i - 2] === b[j - 1];
			const row = rows[i];
			if (row !== undefined)
				row[j] = Math.min(
					at(i - 1, j) + 1,
					at(i, j - 1) + 1,
					at(i - 1, j - 1) + (same ? 0 : 1),
					swapped ? at(i - 2, j - 2) + 1 : Infinity,
				);
		}
	return at(a.length, b.length);
}

const isNear = (word: string, name: string): boolean => {
	const count = edits(word, name);
	return (
		count > 0
		&& count <= MAX_EDITS
		&& count <= Math.max(word.length, name.length) * MAX_EDIT_SHARE
	);
};

/** Within two edits and half the longer word's length; never `word`. */
export const near = (
	word: string,
	names: readonly string[],
): string[] => names.filter(name => isNear(word, name));

/** `error` less the paragraph Optique appends to suggest a name. */
export const withoutHint = (error: string): string => {
	const at = error.lastIndexOf(PARAGRAPH_BREAK);
	return at >= 0 && HINT.test(error.slice(at + PARAGRAPH_BREAK.length))
		? error.slice(0, at)
		: error;
};

const termsOf = (usage: Usage): UsageTerm[] =>
	usage.flatMap(term => [
		term,
		...('terms' in term ? termsOf([term.terms].flat(2)) : []),
	]);

export const secretOptions = (
	usage: Usage,
): ReadonlyMap<string, string> =>
	new Map(
		termsOf(usage).flatMap(term => {
			if (term.type !== 'option' || term.metavar === undefined)
				return [];
			const { names, metavar } = term;
			return [...names, metavar].some(name => SECRET_NAME.test(name))
				? names.map(name => [name, metavar] as const)
				: [];
		}),
	);

export const takesWords = (usage: Usage): boolean =>
	termsOf(usage).some(
		({ type }) => type === 'argument' || type === 'passthrough',
	);

export interface RefusedRun {
	readonly program: string;
	readonly leaves: readonly Leaf[];
	readonly argv: readonly string[];
	readonly valued: ReadonlySet<string>;
	readonly stands: readonly number[];
	readonly landing: Pick<Landing<never>, 'path' | 'read' | 'operands'>;
	readonly onLeaf: boolean;
	/** Whether the landed leaf reads a word of its own, past its name. */
	readonly wordy?: boolean;
	readonly flags: readonly string[];
	readonly secrets: ReadonlyMap<string, string>;
	readonly fills?: Fills;
}

/** A word a run typed on the wrong side of an operand group's verbs. */
export interface Misplaced {
	/**
	 * A `verb` typed where the operand goes, or the `operand` typed after
	 * a verb.
	 */
	readonly kind: 'verb' | 'operand';
	readonly word: string;
	readonly at: number;
	readonly site: LandedOperand;
}

interface Spelling {
	readonly sites: readonly (readonly string[])[];
	readonly spell: (fills: Fills) => string;
}

const asTyped = (line: string): Spelling => ({
	sites: [],
	spell: () => line,
});

const flagName = (token: string): string =>
	token.includes(VALUE_SIGN)
		? token.slice(0, token.indexOf(VALUE_SIGN))
		: token;

const isFlag = (token: string): boolean =>
	token.length > 1 && token.startsWith('-') && token !== OPTIONS_END;

const undashed = (name: string): string => name.replace(/^-+/, '');

const takes = ({ flags }: RefusedRun, token: string): boolean =>
	flags.includes(flagName(token));

const isBundle = (run: RefusedRun, token: string): boolean =>
	/^-[^-=]{2,}$/.test(token)
	&& Array.from(token.slice(1)).every(letter =>
		takes(run, `-${letter}`),
	);

/** The first option not taken or word not read, whichever came first. */
function refusedAt(run: RefusedRun): number | undefined {
	const { argv, valued, stands, landing } = run;
	const unread = stands[landing.read];
	for (const [at, token] of argv.entries()) {
		if (token === OPTIONS_END || at === unread) break;
		const before = argv[at - 1] ?? '';
		if (valued.has(before) && takes(run, before)) continue;
		if (isFlag(token) && !takes(run, token) && !isBundle(run, token))
			return at;
	}
	return unread;
}

/** Shell-quoted, a secret option's value as `<METAVAR>`. */
function shown(
	{ secrets }: RefusedRun,
	words: readonly string[],
): string[] {
	const end = words.indexOf(OPTIONS_END);
	return words.map((word, at) => {
		if (end !== -1 && at > end) return shellWord(word);
		const follows = secrets.get(words[at - 1] ?? '');
		if (follows !== undefined) return `<${follows}>`;
		const name = flagName(word);
		const joins = name === word ? undefined : secrets.get(name);
		return joins === undefined
			? shellWord(word)
			: `${name}${VALUE_SIGN}<${joins}>`;
	});
}

/** Near less the dashes, or the same name under other dashes. */
function flagSpellings(run: RefusedRun, at: number): Spelling[] {
	const { program, argv, flags } = run;
	const token = argv[at] ?? '';
	const name = flagName(token);
	return flags
		.filter(
			flag =>
				flag !== name
				&& (undashed(flag) === undashed(name)
					|| isNear(undashed(name), undashed(flag))),
		)
		.map(flag =>
			asTyped(
				[
					program,
					...shown(run, [
						...argv.slice(0, at),
						`${flag}${token.slice(name.length)}`,
						...argv.slice(at + 1),
					]),
				].join(' '),
			),
		);
}

function nearCommands(
	{ leaves, landing: { path } }: RefusedRun,
	word: string,
): Pick<Leaf, 'path' | 'operands'>[] {
	const depth = path.length;
	const seen = new Set<string>();
	const found: Pick<Leaf, 'path' | 'operands'>[] = [];
	for (const leaf of leaves) {
		const name = leaf.path[depth];
		if (
			name === undefined
			|| seen.has(name)
			|| path.some((above, at) => leaf.path[at] !== above)
		)
			continue;
		seen.add(name);
		const ends = leaf.path.length === depth + 1;
		if (near(word, ends ? leaf.names : [name]).length === 0) continue;
		found.push(
			ends
				? leaf
				: {
						path: leaf.path.slice(0, depth + 1),
						operands: leaf.operands.filter(
							({ group }) => group.length <= depth,
						),
					},
		);
	}
	return found;
}

const isUnder = (leaf: Leaf, group: readonly string[]): boolean =>
	leaf.path.length > group.length
	&& group.every((name, at) => leaf.path[at] === name);

const namedUnder = (
	leaves: readonly Leaf[],
	group: readonly string[],
	word: string,
): Leaf[] =>
	leaves.filter(
		leaf => isUnder(leaf, group) && leaf.names.includes(word),
	);

const isVerb = (
	leaves: readonly Leaf[],
	group: readonly string[],
	word: string,
): boolean =>
	leaves.some(
		leaf =>
			isUnder(leaf, group)
			&& (leaf.path.length === group.length + 1
				? leaf.names.includes(word)
				: leaf.path[group.length] === word),
	);

/**
 * The word `run` typed on the wrong side of an operand group's verbs.
 * An operand after its verb is read only for a leaf that takes no word
 * of its own and only where the innermost operand was left out:
 * elsewhere the word Optique refused cannot be told from here.
 */
export function misplaced(run: RefusedRun): Misplaced | undefined {
	const { argv, stands, landing } = run;
	const site = landing.operands.at(-1);
	if (site === undefined) return undefined;
	if (run.onLeaf) {
		const at = refusedAt(run);
		const word = at === undefined ? undefined : argv[at];
		return at === undefined
			|| word === undefined
			|| at !== stands[landing.read]
			|| isFlag(word)
			|| word === OPTIONS_END
			|| site.word !== undefined
			|| run.wordy === true
			? undefined
			: { kind: 'operand', word, at, site };
	}
	const at = stands[site.at];
	return at === undefined
		|| site.word === undefined
		|| site.quoted
		|| site.group.length !== landing.path.length
		|| namedUnder(run.leaves, site.group, site.word).length === 0
		? undefined
		: { kind: 'verb', word: site.word, at, site };
}

/** A word that names a verb of its group moves behind a `--`. */
function moved(
	run: RefusedRun,
	{ word, at, site }: Misplaced,
): Spelling {
	const { program, argv, stands, landing, leaves } = run;
	const typed = shown(run, argv);
	const left = landing.operands.filter(
		({ word: given }) => given === undefined,
	);
	const above = left.filter(other => other !== site);

	const after = (index: number, fills: Fills): string[] => {
		const here = left.find(other => stands[other.at - 1] === index);
		if (here === undefined) return [];
		if (here === site)
			return [
				...(isVerb(leaves, site.group, word) ? [OPTIONS_END] : []),
				shellWord(word),
			];
		const fill = fills.get(here.group.join(' '));
		return [fill === undefined ? `<${here.metavar}>` : shellWord(fill)];
	};

	return {
		sites: above.map(({ group }) => group),
		spell: fills =>
			[
				program,
				...typed.flatMap((token, index) => [
					...(index === at ? [] : [token]),
					...after(index, fills),
				]),
			].join(' '),
	};
}

function inFull(
	run: RefusedRun,
	found: readonly Pick<Leaf, 'path' | 'operands'>[],
	at: number,
): Spelling[] {
	const words = new Set(run.stands);
	const options = run.argv.slice(0, at).filter((_, i) => !words.has(i));
	const opening = [run.program, ...shown(run, options)].join(' ');
	const rest = shown(run, run.argv.slice(at + 1));
	return found.map(leaf => ({
		sites: leaf.operands.map(({ group }) => group),
		spell: fills => [spelled(opening, leaf, fills), ...rest].join(' '),
	}));
}

function spellingsOf(run: RefusedRun): Spelling[] {
	const wrong = misplaced(run);
	if (wrong?.kind === 'verb')
		return inFull(
			run,
			namedUnder(run.leaves, wrong.site.group, wrong.word),
			wrong.at,
		);
	if (wrong !== undefined) return [moved(run, wrong)];
	const at = refusedAt(run);
	const word = at === undefined ? undefined : run.argv[at];
	if (at === undefined || word === undefined) return [];
	if (isFlag(word)) return flagSpellings(run, at);
	if (run.onLeaf || word === OPTIONS_END) return [];
	const named = run.leaves.filter(({ names }) => names.includes(word));
	return inFull(
		run,
		named.length > 0 ? named : nearCommands(run, word),
		at,
	);
}

/**
 * Command lines to try for the word a parse refused: an option from
 * `flags`, a word from every leaf of that name, else those near it.
 */
export function spellingsFor(run: RefusedRun): string[] {
	return spellingsOf(run).map(({ spell }) =>
		spell(run.fills ?? NO_FILLS),
	);
}

/**
 * The path to each operand group a spelling of `run` passes, outermost
 * first.
 */
export function sitesFor(run: RefusedRun): (readonly string[])[] {
	const found = new Map<string, readonly string[]>();
	for (const { sites } of spellingsOf(run))
		for (const group of sites) found.set(group.join(' '), group);
	return [...found.values()].toSorted((a, b) => a.length - b.length);
}
