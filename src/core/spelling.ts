import type { DocEntry } from '@optique/core/doc';
import type { Usage, UsageTerm } from '@optique/core/usage';

import type { LandedOperand, Landing } from './builders.ts';
import { groupNameAt, OPTIONS_END, wordAt } from './landed.ts';
import type { Leaf } from './leaves.ts';
import { isMarkedSecret } from './marks.ts';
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

/** The metavar of a value masked where the run knows none for it. */
const UNKNOWN_VALUE = 'VALUE';

const NOTHING_KNOWN: ReadonlyMap<string, Known> = new Map();

const SECRET_NAME = /password|passphrase|secret|token|credential/i;

/**
 * Secret only as a whole word of a name: `--api-key`, never
 * `--keyboard`.
 */
const SECRET_WORDS: ReadonlySet<string> = new Set([
	'pass',
	'passwd',
	'pwd',
	'key',
	'auth',
	'apikey',
	'jwt',
	'bearer',
	'cookie',
	'dsn',
]);

const WORD_BREAK = /[^a-z0-9]+/;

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

const termNamesSecret = (term: UsageTerm): boolean =>
	(term.type === 'option' && namesSecret(term.names, term.metavar))
	|| (term.type === 'argument' && namesSecret([], term.metavar));

const takesValue = (term: UsageTerm): boolean =>
	term.type === 'argument'
	|| (term.type === 'option' && term.metavar !== undefined);

/**
 * Whether `term` takes a value never shown: its author marked it, or
 * its names say so. A switch has no value, and is none.
 */
export const isSecretTerm = (term: UsageTerm): boolean =>
	takesValue(term) && (isMarkedSecret(term) || termNamesSecret(term));

/**
 * `isSecretTerm` for a term help lists: one that takes a choice is a
 * secret by no name either. The builder, a description and a help page
 * read this; a `Try:` line reads terms alone, and masks such a choice.
 */
export const isSecretEntry = ({
	term,
	choices,
}: Pick<DocEntry, 'term' | 'choices'>): boolean =>
	takesValue(term)
	&& (isMarkedSecret(term)
		|| (choices === undefined && termNamesSecret(term)));

/** Optimal string alignment: adjacent characters swapped are one edit. */
function edits(a: string, b: string): number {
	const rows = Array.from({ length: a.length + 1 }, (_, i) =>
		Array.from({ length: b.length + 1 }, (_, j) =>
			i === 0 || j === 0 ? i + j : 0,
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

/** The options a command reads, its own with the globals. */
export interface Options {
	/** Every name, an alias too, in the order read. */
	readonly names: ReadonlySet<string>;
	/** Each name of an option that takes a value, to its metavar. */
	readonly valued: ReadonlyMap<string, string>;
	/** The names in `valued` whose value is a secret. */
	readonly secrets: ReadonlySet<string>;
	/**
	 * Whether these are all it reads: not so for a group, nor for a
	 * command behind a route the run never loaded.
	 */
	readonly whole: boolean;
}

/**
 * The options of `usage` at any depth, then `also`, which take no
 * value.
 */
export function optionsOf(
	usage: Usage,
	also: readonly string[] = [],
	whole = true,
): Options {
	const names = new Set<string>();
	const valued = new Map<string, string>();
	const secrets = new Set<string>();
	for (const term of termsOf(usage)) {
		if (term.type !== 'option') continue;
		for (const name of term.names) {
			names.add(name);
			if (term.metavar === undefined) continue;
			valued.set(name, term.metavar);
			if (isSecretTerm(term)) secrets.add(name);
		}
	}
	for (const name of also) names.add(name);
	return { names, valued, secrets, whole };
}

/**
 * The most words `usage` reads: one per argument, the most of its
 * alternatives, and no end of them for one that repeats or passes
 * through.
 */
export const wordsTaken = (usage: Usage): number => {
	let most = 0;
	for (const term of usage)
		switch (term.type) {
			case 'argument':
				most += 1;
				break;
			case 'passthrough':
				return Infinity;
			case 'multiple':
				if (wordsTaken(term.terms) > 0) return Infinity;
				break;
			case 'optional':
			case 'sequence':
				most += wordsTaken(term.terms);
				break;
			case 'exclusive':
				most += Math.max(0, ...term.terms.map(wordsTaken));
				break;
			default:
		}
	return most;
};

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
	/** The leaf landed on, and the most words it reads past its name. */
	readonly leaf?: { readonly words: number };
	/**
	 * The command names, aliases too, of the innermost operand group
	 * landed through.
	 */
	readonly verbs: readonly string[];
	/** The options the command at `path` reads, as far as the run knows. */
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

/** Whether `token` is short options bundled, each one of `names`. */
const isBundle = (names: ReadonlySet<string>, token: string): boolean =>
	/^-[^-=]{2,}$/.test(token)
	&& Array.from(token.slice(1)).every(letter =>
		names.has(`-${letter}`),
	);

/**
 * The first option not taken or word not read, whichever came first.
 * A word past the name of a leaf that reads words is its argument, so
 * an option not taken after it comes first too.
 */
function refusedAt(run: RefusedRun): number | undefined {
	const { argv, stands, landing } = run;
	const { names, valued } = run.options(landing.path);
	const unread = stands[landing.read];
	const pastWords = (run.leaf?.words ?? 0) > 0;
	for (const [at, token] of argv.entries()) {
		if (token === OPTIONS_END || (at === unread && !pastWords)) break;
		if (valued.has(argv[at - 1] ?? '')) continue;
		if (
			isFlag(token)
			&& !names.has(flagName(token))
			&& !isBundle(names, token)
		)
			return at;
	}
	return unread;
}

/** What follows an option on a line, and what masks it. */
interface Read {
	/**
	 * `none` for a switch, `shown` and `masked` for a value, and
	 * `guarded` where a value may follow: the next word is masked unless
	 * it is itself an option the command reads.
	 */
	readonly value: 'none' | 'shown' | 'masked' | 'guarded';
	readonly as: string;
}

/** How one line shows its options: those of the command it spells. */
interface Line {
	readonly names: ReadonlySet<string>;
	readonly read: (name: string) => Read;
}

/**
 * The line of the command at `path`, among the commands the run typed
 * `toward`. A value is shown only where its option is known to be no
 * secret: the command spelled reads it as none, and so does each
 * command typed toward, a command not wholly known counting against it.
 */
function lineOf(
	run: RefusedRun,
	path: readonly string[],
	toward: readonly (readonly string[])[] = [path],
): Line {
	const spelled = run.options(path);
	const others = toward.map(each => run.options(each));

	const clear = (name: string): boolean =>
		others.every(({ names, secrets, whole }) =>
			names.has(name) ? !secrets.has(name) : whole,
		);

	return {
		names: spelled.names,
		read: name => {
			const metavar = spelled.valued.get(name);
			const as = `<${metavar ?? UNKNOWN_VALUE}>`;
			if (!spelled.names.has(name)) return { value: 'guarded', as };
			if (spelled.secrets.has(name)) return { value: 'masked', as };
			if (clear(name))
				return { value: metavar === undefined ? 'none' : 'shown', as };
			return {
				value: metavar === undefined ? 'guarded' : 'masked',
				as,
			};
		},
	};
}

/** `word`, an option token, as `line` shows it, and what follows it. */
function optionShown(
	{ names, read }: Line,
	word: string,
): readonly [string, Read | undefined] {
	const sign = word.indexOf(VALUE_SIGN);
	const name = sign === -1 ? word : word.slice(0, sign);
	if (word.startsWith('--') || word.length === 2 || names.has(name)) {
		const found = read(name);
		if (sign === -1)
			return [
				shellWord(word),
				found.value === 'none' ? undefined : found,
			];
		return [
			found.value === 'shown'
				? shellWord(word)
				: `${shellWord(name)}${VALUE_SIGN}${found.as}`,
			undefined,
		];
	}
	// Short options bundled, as Optique reads them: switches, then at
	// most one that takes the rest of the word, or the next, as its value.
	for (let at = 1; at < word.length; at++) {
		const found = read(`-${word[at]}`);
		if (found.value === 'none') continue;
		const attached = at + 1 < word.length;
		if (found.value === 'shown')
			return [shellWord(word), attached ? undefined : found];
		const head = shellWord(word.slice(0, at + 1));
		if (!attached) return [head, found];
		return [
			`${head}${found.as}`,
			found.value === 'guarded' ? found : undefined,
		];
	}
	return [shellWord(word), undefined];
}

/**
 * `line` at an option that stands in for one the run did not recognise:
 * the option meant is unknown, so a value may follow whatever it reads.
 */
const unsure = (line: Line): Line => ({
	names: line.names,
	read: name => ({ ...line.read(name), value: 'guarded' }),
});

/**
 * Whether `word` starts as an option `names` holds, a value attached or
 * not.
 */
const opens = (names: ReadonlySet<string>, word: string): boolean =>
	names.has(flagName(word))
	|| (!word.startsWith('--') && names.has(word.slice(0, 2)));

/**
 * `words` shell-quoted as `line` shows them, one for one. A `--` ends
 * nothing: an option after one is masked as before one. Where a value
 * may follow, a dash-led word that opens with no option the command
 * reads is masked and the next word with it. The option at `unsureAt`
 * stands in for one the run did not recognise.
 */
function shown(
	line: Line,
	words: readonly string[],
	unsureAt?: number,
): string[] {
	let due: Read | undefined;
	return words.map((word, at) => {
		const follows = due;
		due = undefined;
		if (follows?.value === 'shown') return shellWord(word);
		if (follows?.value === 'masked') return follows.as;
		if (follows?.value === 'guarded' && !opens(line.names, word)) {
			if (isFlag(word)) due = follows;
			return follows.as;
		}
		if (!isFlag(word)) return shellWord(word);
		const [text, next] = optionShown(
			at === unsureAt ? unsure(line) : line,
			word,
		);
		due = next;
		return text;
	});
}

/** An operand's words: `<METAVAR>` where its name says a secret. */
const operandShown = (
	{ metavar }: { readonly metavar: string },
	words: string[],
): string[] => (namesSecret([], metavar) ? [`<${metavar}>`] : words);

/** `run`'s argv as `line` shows it, each secret operand typed masked. */
function argvShown(
	run: RefusedRun,
	line: Line,
	argv: readonly string[],
	unsureAt?: number,
): string[] {
	const sealed = new Map(
		run.landing.operands.flatMap(site =>
			site.word !== undefined && namesSecret([], site.metavar)
				? [[run.stands[wordAt(site)], `<${site.metavar}>`] as const]
				: [],
		),
	);
	return shown(line, argv, unsureAt).map(
		(token, at) => sealed.get(at) ?? token,
	);
}

/**
 * Whether the leaf `run` landed on reads its words with `flag` in place
 * of the option at `at`. Asked only of an option past the leaf's first
 * word, where a word more than the leaf takes, or a value `flag` is
 * left without, is refused in the option's place.
 */
function isReadWith(
	run: RefusedRun,
	at: number,
	flag: string,
): boolean {
	const { argv, stands, landing, leaf } = run;
	const first = stands[landing.read];
	if (leaf === undefined || first === undefined || at < first)
		return true;
	const { valued } = run.options(landing.path);

	const takesNext = (index: number): boolean => {
		const token = argv[index] ?? '';
		return (
			!token.includes(VALUE_SIGN)
			&& valued.has(index === at ? flag : token)
		);
	};

	let words = 0;
	for (let index = first; index < argv.length; index++) {
		const token = argv[index] ?? '';
		if (token === OPTIONS_END) {
			words += argv.length - index - 1;
			break;
		}
		if (!isFlag(token)) words++;
		else if (takesNext(index)) {
			const value = argv[index + 1];
			if (index === at && (value === undefined || isFlag(value)))
				return false;
			index++;
		}
	}
	return words <= leaf.words;
}

/**
 * Near less the dashes, or the same name under other dashes. What was
 * typed for the refused option is shown only where the command landed
 * on is wholly known and reads no secret.
 */
function flagSpellings(run: RefusedRun, at: number): Spelling[] {
	const { program, argv, landing } = run;
	const token = argv[at] ?? '';
	const name = flagName(token);
	const line = lineOf(run, landing.path);
	const { secrets, whole } = run.options(landing.path);
	const unsureAt = whole && secrets.size === 0 ? undefined : at;
	return [...line.names]
		.filter(
			flag =>
				flag !== name
				&& (undashed(flag) === undashed(name)
					|| isNear(undashed(name), undashed(flag)))
				&& isReadWith(run, at, flag),
		)
		.map(flag =>
			asTyped(
				[
					program,
					...argvShown(
						run,
						line,
						[
							...argv.slice(0, at),
							`${flag}${token.slice(name.length)}`,
							...argv.slice(at + 1),
						],
						unsureAt,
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
	site: Leaf['operands'][number],
	known: Knowns,
): string[] => {
	const { fill, verbs = [] } = known.get(siteKey(site.group)) ?? {};
	return fill === undefined || fill === '' || fill === OPTIONS_END
		? [`<${site.metavar}>`]
		: operandShown(site, operandWords(fill, verbs));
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
			|| leaf.words > 0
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
	const typed = argvShown(run, lineOf(run, landing.path), argv);
	const left = landing.operands.filter(
		({ word: given }) => given === undefined,
	);

	const after = (index: number, known: Knowns): string[] => {
		const here = left.find(
			other => stands[groupNameAt(other)] === index,
		);
		if (here === undefined) return [];
		return here === site
			? operandShown(site, operandWords(word, verbs))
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
			: operandShown(given, operandWords(given.word, [], given.quoted));
	};

	const toward = found.map(({ path }) => path);

	return found.map(({ path, operands }) => ({
		sites: operands
			.filter(({ group }) => typed(group) === undefined)
			.map(({ group }) => group),
		spell: known =>
			[
				run.program,
				...shown(lineOf(run, path, toward), options),
				...path.flatMap((name, depth) => {
					const site = operands.find(
						({ group }) => group.length === depth + 1,
					);
					return site === undefined
						? [name]
						: [name, ...(typed(site.group) ?? filled(site, known))];
				}),
				...shown(lineOf(run, path, toward), rest),
			].join(' '),
	}));
}

/**
 * The commands the word `run` was refused at names, else those near it;
 * none for an option, or under a leaf.
 */
export function commandsNear(
	run: RefusedRun,
): Pick<Leaf, 'path' | 'operands'>[] {
	const at = refusedAt(run);
	const word = at === undefined ? undefined : run.argv[at];
	if (word === undefined || isFlag(word)) return [];
	if (run.leaf !== undefined || word === OPTIONS_END) return [];
	const named = run.leaves.filter(({ names }) => names.includes(word));
	return named.length > 0 ? named : nearCommands(run, word);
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
	return inFull(run, commandsNear(run), at);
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
