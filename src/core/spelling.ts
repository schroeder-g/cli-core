import type { Usage, UsageTerm } from '@optique/core/usage';

import type { LandedOperand, Landing } from './builders.ts';
import { OPTIONS_END } from './landed.ts';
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

/** A value masked where the run knows no metavar for it. */
const UNKNOWN_VALUE = '<VALUE>';

const NOTHING_KNOWN: ReadonlyMap<string, Known> = new Map();

const NO_QUOTES: ReadonlySet<number> = new Set();

const SECRET_NAME = /password|passphrase|secret|token|credential/i;

/**
 * Secret only as a whole word of a name: `--api-key`, never
 * `--keyboard`.
 */
const SECRET_WORDS: ReadonlySet<string> = new Set([
	'pass',
	'key',
	'auth',
	'apikey',
]);

const WORD_BREAK = /[^a-z0-9]+/;

const SECRET_MARK = Symbol('secret');

const COMPUTED_MARK = Symbol('computed');

/**
 * Whether a field so named holds a secret, where its author marked
 * none: the one rule of names help, a description, the builder and a
 * spelling read.
 */
export const namesSecret = (
	names: readonly string[],
	metavar = '',
): boolean =>
	[...names, metavar].some(
		name =>
			SECRET_NAME.test(name)
			|| name
				.toLowerCase()
				.split(WORD_BREAK)
				.some(word => SECRET_WORDS.has(word)),
	);

/** `term`, marked a secret whatever its names. */
export const markedSecret = <T extends UsageTerm>(term: T): T =>
	term.type === 'option' || term.type === 'argument'
		? { ...term, [SECRET_MARK]: true }
		: term;

/** `term`, its default marked as computed by each run. */
export const markedComputed = <T extends UsageTerm>(term: T): T => ({
	...term,
	[COMPUTED_MARK]: true,
});

/** Whether `term`'s default is computed by each run, so none is shown. */
export const isComputedTerm = (term: UsageTerm): boolean =>
	COMPUTED_MARK in term;

/** Whether `term`'s value is never shown: by its mark, else its names. */
export const isSecretTerm = (term: UsageTerm): boolean =>
	(term.type === 'option' && namesSecret(term.names, term.metavar))
	|| (term.type === 'argument' && namesSecret([], term.metavar))
	|| ((term.type === 'option' || term.type === 'argument')
		&& SECRET_MARK in term);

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

/** The options one command line reads: a leaf's with the globals. */
export interface Options {
	/** Every name, an alias too. */
	readonly names: ReadonlySet<string>;
	/** Each name of a secret option that takes a value, to its metavar. */
	readonly secrets: ReadonlyMap<string, string>;
}

/** The options of `usage` at any depth, and `also`, named and no more. */
export function optionsOf(
	usage: Usage,
	also: readonly string[] = [],
): Options {
	const names = new Set(also);
	const secrets = new Map<string, string>();
	for (const term of termsOf(usage)) {
		if (term.type !== 'option') continue;
		for (const name of term.names) {
			names.add(name);
			if (term.metavar !== undefined && isSecretTerm(term))
				secrets.set(name, term.metavar);
		}
	}
	return { names, secrets };
}

export const takesWords = (usage: Usage): boolean =>
	termsOf(usage).some(
		({ type }) => type === 'argument' || type === 'passthrough',
	);

/** The one key of an operand group among a run's: its path. */
export const siteKey = (group: readonly string[]): string =>
	group.join(' ');

/**
 * What a spelling reads of an operand group whose operand the run left
 * out.
 */
export interface Known {
	readonly fill?: string;
	/** The names of the group's commands, aliases too. */
	readonly verbs: readonly string[];
}

type Knowns = ReadonlyMap<string, Known>;

export interface RefusedRun {
	readonly program: string;
	readonly leaves: readonly Leaf[];
	readonly argv: readonly string[];
	readonly valued: ReadonlySet<string>;
	readonly stands: readonly number[];
	readonly landing: Pick<Landing<never>, 'path' | 'read' | 'operands'>;
	/** The leaf landed on; `wordy` where it reads a word past its name. */
	readonly leaf?: { readonly wordy: boolean };
	/**
	 * The command names, aliases too, of the innermost operand group
	 * landed through.
	 */
	readonly verbs: readonly string[];
	readonly flags: readonly string[];
	/**
	 * The options the command at `path` reads, as far as the run loaded
	 * it: a route it never loaded has the globals alone.
	 */
	readonly options: (path: readonly string[]) => Options;
}

export type Misplaced =
	| {
			readonly kind: 'verb';
			readonly at: number;
			readonly site: LandedOperand & { readonly word: string };
	  }
	| {
			readonly kind: 'operand';
			readonly word: string;
			readonly at: number;
			readonly site: LandedOperand;
	  };

export interface Spelling {
	/** Each operand group it passes with no word typed, read from `known`. */
	readonly sites: readonly (readonly string[])[];
	readonly spell: (known: Knowns) => string;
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

/** Whether `token` is short options bundled, each one `named`. */
const isBundle = (
	named: (name: string) => boolean,
	token: string,
): boolean =>
	/^-[^-=]{2,}$/.test(token)
	&& Array.from(token.slice(1)).every(letter => named(`-${letter}`));

/** The first option not taken or word not read, whichever came first. */
function refusedAt(run: RefusedRun): number | undefined {
	const { argv, valued, stands, landing } = run;
	const unread = stands[landing.read];
	for (const [at, token] of argv.entries()) {
		if (token === OPTIONS_END || at === unread) break;
		const before = argv[at - 1] ?? '';
		if (valued.has(before) && takes(run, before)) continue;
		if (
			isFlag(token)
			&& !takes(run, token)
			&& !isBundle(name => takes(run, name), token)
		)
			return at;
	}
	return unread;
}

/**
 * Whether `token` is an option `known` does not hold: one mistyped, or
 * one of a route the run never loaded, whose value may be a secret.
 */
const isUnknown = ({ names }: Options, token: string): boolean =>
	isFlag(token)
	&& !token.includes(VALUE_SIGN)
	&& !names.has(token)
	&& !isBundle(name => names.has(name), token);

/** Where in `argv` a `--` quotes an operand, and so ends no options. */
const quotesOf = ({
	stands,
	landing,
}: RefusedRun): ReadonlySet<number> =>
	new Set(
		landing.operands.flatMap(({ quoted, at }) => {
			const index = stands[at];
			return quoted && index !== undefined ? [index] : [];
		}),
	);

/**
 * Shell-quoted for the command at `path`, up to the `--` that ends the
 * options, none of `quotes`. A secret option's value is `<METAVAR>`
 * under each of its names, and the word after an option the command is
 * not known to read is `<VALUE>`: it is shown only where it is known
 * to be no secret.
 */
function shown(
	run: RefusedRun,
	path: readonly string[],
	words: readonly string[],
	quotes: ReadonlySet<number> = NO_QUOTES,
): string[] {
	const known = run.options(path);
	const end = words.findIndex(
		(word, at) => word === OPTIONS_END && !quotes.has(at),
	);
	return words.map((word, at) => {
		if (end !== -1 && at > end) return shellWord(word);
		const before = words[at - 1] ?? '';
		const follows = known.secrets.get(before);
		if (follows !== undefined) return `<${follows}>`;
		if (isUnknown(known, before) && !isFlag(word)) return UNKNOWN_VALUE;
		const name = flagName(word);
		if (name === word) return shellWord(word);
		const joins = known.secrets.get(name);
		if (joins !== undefined) return `${name}${VALUE_SIGN}<${joins}>`;
		return isUnknown(known, name)
			? `${name}${VALUE_SIGN}${UNKNOWN_VALUE}`
			: shellWord(word);
	});
}

/** Near less the dashes, or the same name under other dashes. */
function flagSpellings(run: RefusedRun, at: number): Spelling[] {
	const { program, argv, flags, landing } = run;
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
					...shown(
						run,
						landing.path,
						[
							...argv.slice(0, at),
							`${flag}${token.slice(name.length)}`,
							...argv.slice(at + 1),
						],
						quotesOf(run),
					),
				].join(' '),
			),
		);
}

/** Whether `leaf` is the command at `path` or one below it. */
export const isWithin = (
	leaf: Pick<Leaf, 'path'>,
	path: readonly string[],
): boolean => path.every((name, at) => leaf.path[at] === name);

/** Whether `leaf` is below the group at `group`. */
export const isUnder = (
	leaf: Pick<Leaf, 'path'>,
	group: readonly string[],
): boolean => leaf.path.length > group.length && isWithin(leaf, group);

function nearCommands(
	{ leaves, landing: { path } }: RefusedRun,
	word: string,
): Pick<Leaf, 'path' | 'operands'>[] {
	const depth = path.length;
	const seen = new Set<string>();
	const found: Pick<Leaf, 'path' | 'operands'>[] = [];
	for (const leaf of leaves) {
		const name = leaf.path[depth];
		if (name === undefined || seen.has(name) || !isUnder(leaf, path))
			continue;
		seen.add(name);
		const ends = leaf.path.length === depth + 1;
		const names = ends ? leaf.names : (leaf.groups[depth] ?? [name]);
		if (near(word, names).length === 0) continue;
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

const namedUnder = (
	leaves: readonly Leaf[],
	group: readonly string[],
	word: string,
): Leaf[] =>
	leaves.filter(
		leaf => isUnder(leaf, group) && leaf.names.includes(word),
	);

/**
 * An operand's word as a run reads it for one: behind a `--` where it
 * would read as an option or as one of its group's `verbs`.
 */
const operandWords = (
	word: string,
	verbs: readonly string[],
	quoted = false,
): string[] =>
	quoted || word.startsWith('-') || verbs.includes(word)
		? [OPTIONS_END, shellWord(word)]
		: [shellWord(word)];

/**
 * An operand left out: its fill, else `<METAVAR>`, as for a fill no run
 * can read.
 */
const filled = (
	{ group, metavar }: Leaf['operands'][number],
	known: Knowns,
): string[] => {
	const { fill, verbs = [] } = known.get(siteKey(group)) ?? {};
	return fill === undefined || fill === '' || fill === OPTIONS_END
		? [`<${metavar}>`]
		: operandWords(fill, verbs);
};

/**
 * The word `run` typed on the wrong side of an operand group's verbs.
 * An operand after its verb is read only for a leaf that takes no word
 * of its own and only where the innermost operand was left out:
 * elsewhere the word Optique refused cannot be told from here.
 */
function misplaced(run: RefusedRun): Misplaced | undefined {
	const { argv, stands, landing, leaf } = run;
	const site = landing.operands.at(-1);
	if (site === undefined) return undefined;
	const { word: typed } = site;
	if (leaf !== undefined) {
		const at = refusedAt(run);
		const word = at === undefined ? undefined : argv[at];
		return at === undefined
			|| word === undefined
			|| at !== stands[landing.read]
			|| isFlag(word)
			|| word === OPTIONS_END
			|| typed !== undefined
			|| leaf.wordy
			? undefined
			: { kind: 'operand', word, at, site };
	}
	const at = stands[site.at];
	return at === undefined
		|| typed === undefined
		|| site.quoted
		|| site.group.length !== landing.path.length
		|| namedUnder(run.leaves, site.group, typed).length === 0
		? undefined
		: { kind: 'verb', at, site: { ...site, word: typed } };
}

function moved(
	run: RefusedRun,
	{ word, at, site }: Misplaced & { kind: 'operand' },
): Spelling {
	const { program, argv, stands, landing, verbs } = run;
	const typed = shown(run, landing.path, argv, quotesOf(run));
	const left = landing.operands.filter(
		({ word: given }) => given === undefined,
	);

	const after = (index: number, known: Knowns): string[] => {
		const here = left.find(other => stands[other.at - 1] === index);
		if (here === undefined) return [];
		return here === site
			? operandWords(word, verbs)
			: filled(here, known);
	};

	return {
		sites: left
			.filter(other => other !== site)
			.map(({ group }) => group),
		spell: known =>
			[
				program,
				...typed.flatMap((token, index) => [
					...(index === at ? [] : [token]),
					...after(index, known),
				]),
			].join(' '),
	};
}

/**
 * Each leaf of `found` in place of the word at `at`. A word the run
 * typed for an operand on the way stays; `verb`, typed in an operand's
 * place, is none.
 */
function inFull(
	run: RefusedRun,
	found: readonly Pick<Leaf, 'path' | 'operands'>[],
	at: number,
	verb?: LandedOperand,
): Spelling[] {
	const words = new Set(run.stands);
	const options = run.argv.slice(0, at).filter((_, i) => !words.has(i));
	const rest = run.argv.slice(at + 1);

	const typed = (group: readonly string[]): string[] | undefined => {
		const key = siteKey(group);
		const given = run.landing.operands.find(
			other => siteKey(other.group) === key,
		);
		return given?.word === undefined
			|| (verb !== undefined && siteKey(verb.group) === key)
			? undefined
			: operandWords(given.word, [], given.quoted);
	};

	return found.map(({ path, operands }) => ({
		sites: operands
			.filter(({ group }) => typed(group) === undefined)
			.map(({ group }) => group),
		spell: known =>
			[
				run.program,
				...shown(run, path, options),
				...path.flatMap((name, depth) => {
					const site = operands.find(
						({ group }) => group.length === depth + 1,
					);
					return site === undefined
						? [name]
						: [name, ...(typed(site.group) ?? filled(site, known))];
				}),
				...shown(run, path, rest),
			].join(' '),
	}));
}

function spellingsOf(
	run: RefusedRun,
	wrong: Misplaced | undefined,
): Spelling[] {
	if (wrong?.kind === 'verb')
		return inFull(
			run,
			namedUnder(run.leaves, wrong.site.group, wrong.site.word),
			wrong.at,
			wrong.site,
		);
	if (wrong !== undefined) return [moved(run, wrong)];
	const at = refusedAt(run);
	const word = at === undefined ? undefined : run.argv[at];
	if (at === undefined || word === undefined) return [];
	if (isFlag(word)) return flagSpellings(run, at);
	if (run.leaf !== undefined || word === OPTIONS_END) return [];
	const named = run.leaves.filter(({ names }) => names.includes(word));
	return inFull(
		run,
		named.length > 0 ? named : nearCommands(run, word),
		at,
	);
}

/**
 * What `run` was refused for, read once: the word on the wrong side of
 * an operand group's verbs, if one, and the command lines to try. A
 * spelling is written over what is `Known` of its `sites`, so no caller
 * can spell one without them.
 */
export function refusalOf(run: RefusedRun): {
	readonly wrong: Misplaced | undefined;
	readonly spellings: readonly Spelling[];
} {
	const wrong = misplaced(run);
	return { wrong, spellings: spellingsOf(run, wrong) };
}

/**
 * Command lines to try for what a run was refused for: an option from
 * `flags`, a word from every leaf of that name, else those near it, a
 * verb typed in an operand's place, or an operand typed after its verb.
 */
export function spellingsFor(
	run: RefusedRun,
	known: Knowns = NOTHING_KNOWN,
): string[] {
	return refusalOf(run).spellings.map(({ spell }) => spell(known));
}
