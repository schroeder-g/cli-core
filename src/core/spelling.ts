import type { Usage, UsageTerm } from '@optique/core/usage';

import type { LandedOperand, Landing } from './builders.ts';
import { OPTIONS_END } from './landed.ts';
import { spelled } from './leaves.ts';
import type { Leaf } from './leaves.ts';
import { shellWord } from './plan.ts';

/** The most edits between a word and a name near it. */
const MAX_EDITS = 2;

/** The edits a near name may hold, as a share of the longer word. */
const MAX_EDIT_SHARE = 0.5;

/** What separates Optique's hint from the error it follows. */
const PARAGRAPH_BREAK = '\n\n';

const ESCAPE = '\u001b';

/** How Optique's hint opens, past any styling a terminal gets. */
const HINT = new RegExp(
	String.raw`^(?:${ESCAPE}\[[\d;]*m)*Did you mean `,
);

const VALUE_SIGN = '=';

/** Each operand a spelling carries a value for, as `spelled` reads them. */
type Fills = ReadonlyMap<string, string>;

const NO_FILLS: Fills = new Map();

/**
 * What names a value that is never shown: an option's name or its
 * metavar holding one of these words.
 */
export const SECRET_NAME = /password|passphrase|secret|token/i;

/**
 * The edits between `a` and `b` under optimal string alignment: an
 * insertion, a deletion, a substitution, or two adjacent characters
 * swapped, each one edit.
 */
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

/** Whether `name` is near `word`, and not the word itself. */
const isNear = (word: string, name: string): boolean => {
	const count = edits(word, name);
	return (
		count > 0
		&& count <= MAX_EDITS
		&& count <= Math.max(word.length, name.length) * MAX_EDIT_SHARE
	);
};

/**
 * The `names` near `word`, in their order: within two edits, two
 * adjacent characters swapped counting as one, and at most half the
 * longer word's length; never the word itself.
 */
export const near = (
	word: string,
	names: readonly string[],
): string[] => names.filter(name => isNear(word, name));

/**
 * `error`, Optique's text of a refusal, less the paragraph it appends
 * to suggest a name: the base error alone. Text that ends on no such
 * paragraph is answered as it is.
 */
export const withoutHint = (error: string): string => {
	const at = error.lastIndexOf(PARAGRAPH_BREAK);
	return at >= 0 && HINT.test(error.slice(at + PARAGRAPH_BREAK.length))
		? error.slice(0, at)
		: error;
};

/** Every term of `usage`, each one a term nests after it. */
const termsOf = (usage: Usage): UsageTerm[] =>
	usage.flatMap(term => [
		term,
		...('terms' in term ? termsOf([term.terms].flat(2)) : []),
	]);

/**
 * Each option of `usage` whose value is never shown, by every name it
 * takes, with its metavar: an option that takes a value and whose name
 * or metavar is a `SECRET_NAME`.
 */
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

/** Whether `usage` reads a word of its own: an argument, or the rest. */
export const takesWords = (usage: Usage): boolean =>
	termsOf(usage).some(
		({ type }) => type === 'argument' || type === 'passthrough',
	);

/**
 * A run refused, by Optique's parse or at an operand group, as the
 * spellings to try are read.
 */
export interface RefusedRun {
	/** The program's name, which opens every spelling. */
	readonly program: string;
	/** Every leaf of the program's tree, as `leavesOf` answers them. */
	readonly leaves: readonly Leaf[];
	/** The run's words, options and all, as typed. */
	readonly argv: readonly string[];
	/** The option names whose next word is their value. */
	readonly valued: ReadonlySet<string>;
	/** Where in `argv` each word stands, as `landedAt` answers them. */
	readonly stands: readonly number[];
	/** Where those words landed. */
	readonly landing: Pick<Landing<never>, 'path' | 'read' | 'operands'>;
	/** Whether they landed on a leaf, not at a group or the root. */
	readonly onLeaf: boolean;
	/** Whether that leaf reads a word of its own, past its name. */
	readonly wordy?: boolean;
	/**
	 * The option names the run takes where it landed, in help's order:
	 * the leaf's own, then the program's globals.
	 */
	readonly flags: readonly string[];
	/** The options whose value is never shown, as `secretOptions` reads. */
	readonly secrets: ReadonlyMap<string, string>;
	/** Each operand to spell by a value, as `spelled` reads them. */
	readonly fills?: Fills;
}

/** A word a run typed on the wrong side of an operand group's verbs. */
export interface Misplaced {
	/**
	 * What the word is: a `verb` from below the group, typed where its
	 * operand goes, or the `operand`, typed after one of its verbs.
	 */
	readonly kind: 'verb' | 'operand';
	readonly word: string;
	/** Where in the run's `argv` the word stands. */
	readonly at: number;
	/** The operand's site: the innermost on the way. */
	readonly site: LandedOperand;
}

/** One spelling to try, written once its operands' values are known. */
interface Spelling {
	/** The path to each operand group whose operand it spells. */
	readonly sites: readonly (readonly string[])[];
	readonly spell: (fills: Fills) => string;
}

/** A spelling that passes no operand: `line` as it stands. */
const asTyped = (line: string): Spelling => ({
	sites: [],
	spell: () => line,
});

/** An option's name as typed, less the value an `=` joins to it. */
const flagName = (token: string): string =>
	token.includes(VALUE_SIGN)
		? token.slice(0, token.indexOf(VALUE_SIGN))
		: token;

const isFlag = (token: string): boolean =>
	token.length > 1 && token.startsWith('-') && token !== OPTIONS_END;

const undashed = (name: string): string => name.replace(/^-+/, '');

/** Whether the run takes `token`, an option as typed, where it landed. */
const takes = ({ flags }: RefusedRun, token: string): boolean =>
	flags.includes(flagName(token));

/** Whether `token` is short options bundled, `-vq`, each one taken. */
const isBundle = (run: RefusedRun, token: string): boolean =>
	/^-[^-=]{2,}$/.test(token)
	&& Array.from(token.slice(1)).every(letter =>
		takes(run, `-${letter}`),
	);

/**
 * Where in `argv` the refused word stands: the first option the run
 * does not take, before any `--`, or the first word the landing did not
 * read, whichever was typed first; none when every word was read.
 */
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

/**
 * `words` as a spelling shows them, each quoted as a shell takes it,
 * but the value of a secret option before any `--`, which is shown as
 * `<METAVAR>` whether it follows the option or an `=` joins it.
 */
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

/**
 * The spellings of `argv` with the option at `at` as each one near it:
 * another option within the near measure of it, their dashes left out,
 * or the same name under other dashes.
 */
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

/**
 * The commands of the group at `path` near `word`, in the tree's order:
 * a leaf in full, a group to its name.
 */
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

/** Whether `leaf` stands under the group at `group`, at any depth. */
const isUnder = (leaf: Leaf, group: readonly string[]): boolean =>
	leaf.path.length > group.length
	&& group.every((name, at) => leaf.path[at] === name);

/** The leaves under the group at `group` that `word` names. */
const namedUnder = (
	leaves: readonly Leaf[],
	group: readonly string[],
	word: string,
): Leaf[] =>
	leaves.filter(
		leaf => isUnder(leaf, group) && leaf.names.includes(word),
	);

/** Whether `word` names a command of the group at `group` itself. */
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
 * The word `run` typed on the wrong side of an operand group's verbs,
 * read from where its words landed; none for any other run. A run that
 * stops at an operand group, its operand typed with no `--` and naming
 * a leaf below the group, typed a verb in the operand's place. A leaf
 * that reads no word of its own, reached with the innermost operand on
 * the way left out, was typed that operand after it: the first word
 * past the leaf, unless an option the run does not take comes first.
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

/**
 * The run's own words with the operand at `at` moved to its `site`,
 * behind a `--` where it names a verb of its group, and each operand
 * left out above it spelled after its group's name.
 */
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

	/** What follows the token at `index`: an operand its group left out. */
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

/**
 * Each leaf of `found` in full from the program's name: the options
 * typed before the word at `at` after the name, the words typed after
 * it carried.
 */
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

/** Each spelling to try for `run`, its operands not yet filled. */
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
 * The spellings to try in place of what `run` was refused for, each
 * from the program's name and in the tree's order; none when nothing
 * fits. A verb typed in an operand's place is spelled as every leaf of
 * that name below the group, and an operand typed after its verb as the
 * run's own words with it moved before the verb. A refused option is
 * spelled as each option near it that the run takes where it landed,
 * in the run's own words. A word refused at a group is spelled as every
 * leaf of that name anywhere in the tree, else as each command of that
 * group near it. A leaf's spelling keeps the options typed before the
 * refused word after the program's name and carries the words typed
 * after it, each operand it passes as `run.fills` holds it, else as
 * `<METAVAR>`. No spelling shows a secret option's value.
 */
export function spellingsFor(run: RefusedRun): string[] {
	return spellingsOf(run).map(({ spell }) =>
		spell(run.fills ?? NO_FILLS),
	);
}

/**
 * The path to each operand group whose operand a spelling of `run`
 * passes, outermost first and once each: the operands to fill.
 */
export function sitesFor(run: RefusedRun): (readonly string[])[] {
	const found = new Map<string, readonly string[]>();
	for (const { sites } of spellingsOf(run))
		for (const group of sites) found.set(group.join(' '), group);
	return [...found.values()].toSorted((a, b) => a.length - b.length);
}
