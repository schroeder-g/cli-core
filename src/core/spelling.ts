import type { Usage } from '@optique/core/usage';

import type { Landing } from './builders.ts';
import { landedAt } from './landed.ts';
import { spelled } from './leaves.ts';
import type { Leaf } from './leaves.ts';
import { shellLine } from './plan.ts';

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

const OPTIONS_END = '--';

const VALUE_SIGN = '=';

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

/** Every option name in `usage`, in its order. */
export const optionNames = (usage: Usage): string[] =>
	usage.flatMap(term => {
		switch (term.type) {
			case 'option':
				return [...term.names];
			case 'exclusive':
				return term.terms.flatMap(optionNames);
			case 'optional':
			case 'multiple':
			case 'sequence':
				return optionNames(term.terms);
			default:
				return [];
		}
	});

/** A run Optique's parse refused, as the spellings to try are read. */
export interface RefusedRun {
	/** The program's name, which opens every spelling. */
	readonly program: string;
	/** Every leaf of the program's tree, as `leavesOf` answers them. */
	readonly leaves: readonly Leaf[];
	/** The run's words, options and all, as typed. */
	readonly argv: readonly string[];
	/** The option names whose next word is their value. */
	readonly valued: ReadonlySet<string>;
	/** Where the words `landedAt` keeps of `argv` landed. */
	readonly landing: Pick<Landing<never>, 'path' | 'read'>;
	/** Whether they landed on a leaf, not at a group or the root. */
	readonly onLeaf: boolean;
	/**
	 * The option names the run takes where it landed, in help's order:
	 * the leaf's own, then the program's globals.
	 */
	readonly flags: readonly string[];
	/** Whether the run takes `token`, an option as typed, there. */
	readonly takes: (token: string) => boolean;
	/** Each operand to spell by a value, as `spelled` reads them. */
	readonly fills?: ReadonlyMap<string, string>;
}

/** An option's name as typed, less the value an `=` joins to it. */
const flagName = (token: string): string =>
	token.includes(VALUE_SIGN)
		? token.slice(0, token.indexOf(VALUE_SIGN))
		: token;

const isFlag = (token: string): boolean =>
	token.length > 1 && token.startsWith('-') && token !== OPTIONS_END;

const undashed = (name: string): string => name.replace(/^-+/, '');

/** Whether `token` is short options bundled, `-vq`, each one taken. */
const isBundle = (
	token: string,
	takes: (token: string) => boolean,
): boolean =>
	/^-[^-=]{2,}$/.test(token)
	&& Array.from(token.slice(1)).every(letter => takes(`-${letter}`));

/**
 * Where in `argv` the refused word stands: the first option the run
 * does not take, before any `--`, or the first word the landing did not
 * read, whichever was typed first; none when every word was read.
 */
function refusedAt({
	argv,
	valued,
	landing,
	takes,
}: RefusedRun): number | undefined {
	const unread = landedAt(argv, valued)[landing.read];
	for (const [at, token] of argv.entries()) {
		if (token === OPTIONS_END || at === unread) break;
		if (valued.has(argv[at - 1] ?? '') && takes(argv[at - 1] ?? ''))
			continue;
		if (isFlag(token) && !takes(token) && !isBundle(token, takes))
			return at;
	}
	return unread;
}

/** The spellings of `argv` with the option at `at` as each near one. */
function flagSpellings(
	{ program, argv, flags }: RefusedRun,
	at: number,
): string[] {
	const token = argv[at] ?? '';
	const name = flagName(token);
	const others = flags.filter(flag => flag !== name);
	return others
		.filter(flag => isNear(undashed(name), undashed(flag)))
		.map(flag =>
			shellLine([
				program,
				...argv.slice(0, at),
				`${flag}${token.slice(name.length)}`,
				...argv.slice(at + 1),
			]),
		);
}

/**
 * The spellings of the commands of the group at `path` near `word`,
 * each from the program's name: a leaf in full, a group to its name.
 */
function nearSpellings(
	{ program, leaves, landing: { path }, fills }: RefusedRun,
	word: string,
	rest: readonly string[],
): string[] {
	const depth = path.length;
	const seen = new Set<string>();
	const found: string[] = [];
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
			spelled(
				program,
				ends
					? leaf
					: {
							path: leaf.path.slice(0, depth + 1),
							operands: leaf.operands.filter(
								({ group }) => group.length <= depth,
							),
						},
				fills,
				rest,
			),
		);
	}
	return found;
}

/**
 * The spellings to try in place of the word a parse refused, each from
 * the program's name and in the tree's order; none when nothing fits.
 * A refused option is spelled as each option near it that the run takes
 * where it landed, in the run's own words. A word refused at a group
 * is spelled as every leaf of that name anywhere in the tree, else as
 * each command of that group near it, the words typed after it carried.
 */
export function spellingsFor(run: RefusedRun): string[] {
	const at = refusedAt(run);
	const word = at === undefined ? undefined : run.argv[at];
	if (at === undefined || word === undefined) return [];
	if (isFlag(word)) return flagSpellings(run, at);
	if (run.onLeaf || word === OPTIONS_END) return [];
	const rest = run.argv.slice(at + 1);
	const named = run.leaves.filter(({ names }) => names.includes(word));
	return named.length > 0
		? named.map(leaf => spelled(run.program, leaf, run.fills, rest))
		: nearSpellings(run, word, rest);
}
