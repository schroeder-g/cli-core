import type { LandedOperand, Landing } from '../tree/landing.ts';
import { groupNameAt, OPTIONS_END, wordAt } from '../landed.ts';
import type { Leaf } from '../tree/leaves.ts';
import { isUnder } from '../tree/leaves.ts';
import { shellWord } from '../plan.ts';
import { namesSecret } from '../tree/options.ts';
import type { Options } from '../tree/options.ts';
import { isNear, near } from './near.ts';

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

/** `error` without the paragraph Optique appends to suggest a name. */
export function withoutHint(error: string): string {
	const at = error.lastIndexOf(PARAGRAPH_BREAK);
	return at >= 0 && HINT.test(error.slice(at + PARAGRAPH_BREAK.length))
		? error.slice(0, at)
		: error;
}

/** The one key an operand group is looked up by: its path. */
export const siteKey = (group: readonly string[]): string =>
	group.join(' ');

/** What a spelling reads of an operand group whose operand was left out. */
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

/** Whether `token` bundles short options, each one of `names`. */
const isBundle = (names: ReadonlySet<string>, token: string): boolean =>
	/^-[^-=]{2,}$/.test(token)
	&& Array.from(token.slice(1)).every(letter =>
		names.has(`-${letter}`),
	);

/**
 * The first option not taken or word not read, whichever comes first.
 * A word past the name of a leaf that reads words is its argument, so
 * an option not taken after it still wins.
 */
function refusedAt(attempt: RefusedRun): number | undefined {
	const { argv, stands, landing } = attempt;
	const { names, valued } = attempt.options(landing.path);
	const unread = stands[landing.read];
	const pastWords = (attempt.leaf?.words ?? 0) > 0;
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

/**
 * The rule for the word after an option, and `as`, the text that masks
 * it.
 */
interface ValueRule {
	/**
	 * `none` for a switch, `shown` and `masked` for a value, and
	 * `guarded` where a value may follow: the next word is masked unless
	 * it is itself an option the command reads.
	 */
	readonly value: 'none' | 'shown' | 'masked' | 'guarded';
	readonly as: string;
}

/** How a command's options show on a command line: as it reads them. */
interface OptionView {
	readonly names: ReadonlySet<string>;
	readonly ruleOf: (name: string) => ValueRule;
}

/**
 * The {@link OptionView} of the command at `path`, among the commands
 * spelled `toward`. A value is shown only where its option is known to
 * be no secret: the command at `path` reads it as none, and so does
 * each of `toward`, a command not wholly known counting against it.
 */
function viewOf(
	attempt: RefusedRun,
	path: readonly string[],
	toward: readonly (readonly string[])[] = [path],
): OptionView {
	const spelled = attempt.options(path);
	const others = toward.map(each => attempt.options(each));

	const clear = (name: string): boolean =>
		others.every(({ names, secrets, whole }) =>
			names.has(name) ? !secrets.has(name) : whole,
		);

	return {
		names: spelled.names,
		ruleOf: name => {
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

/**
 * `word`, an option token, as shown, and the {@link ValueRule} of the
 * word after it: `undefined` where no value follows apart.
 */
function optionShown(
	{ names, ruleOf }: OptionView,
	word: string,
): readonly [string, ValueRule | undefined] {
	const sign = word.indexOf(VALUE_SIGN);
	const name = sign === -1 ? word : word.slice(0, sign);
	if (word.startsWith('--') || word.length === 2 || names.has(name)) {
		const found = ruleOf(name);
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
		const found = ruleOf(`-${word[at]}`);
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
 * `view` at an option standing in for one the run did not recognise:
 * the option meant is unknown, so a value may follow any name.
 */
const unsure = (view: OptionView): OptionView => ({
	names: view.names,
	ruleOf: name => ({ ...view.ruleOf(name), value: 'guarded' }),
});

/**
 * Whether `word` opens with an option in `names`, a value attached or
 * not.
 */
const opens = (names: ReadonlySet<string>, word: string): boolean =>
	names.has(flagName(word))
	|| (!word.startsWith('--') && names.has(word.slice(0, 2)));

/**
 * `words` shell-quoted as `view` shows them, one for one. A `--` ends
 * nothing: an option after one is masked as before one. Where a value
 * may follow, a word opening with no option the command reads is
 * masked, and a dash-led one masks the next word too. The option at
 * `unsureAt` stands in for one the run did not recognise.
 */
function shown(
	view: OptionView,
	words: readonly string[],
	unsureAt?: number,
): string[] {
	let due: ValueRule | undefined;
	return words.map((word, at) => {
		const follows = due;
		due = undefined;
		if (follows?.value === 'shown') return shellWord(word);
		if (follows?.value === 'masked') return follows.as;
		if (follows?.value === 'guarded' && !opens(view.names, word)) {
			if (isFlag(word)) due = follows;
			return follows.as;
		}
		if (!isFlag(word)) return shellWord(word);
		const [text, next] = optionShown(
			at === unsureAt ? unsure(view) : view,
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

/**
 * `argv` as `view` shows it, each secret operand `attempt` typed masked
 * at its index, so `argv` keeps the indices of `attempt.argv`.
 */
function argvShown(
	attempt: RefusedRun,
	view: OptionView,
	argv: readonly string[],
	unsureAt?: number,
): string[] {
	const sealed = new Map(
		attempt.landing.operands.flatMap(site =>
			site.word !== undefined && namesSecret([], site.metavar)
				? [[attempt.stands[wordAt(site)], `<${site.metavar}>`] as const]
				: [],
		),
	);
	return shown(view, argv, unsureAt).map(
		(token, at) => sealed.get(at) ?? token,
	);
}

/**
 * Whether the leaf `attempt` landed on reads its words with `flag` in
 * place of the option at `at`. Asked only of an option past the leaf's
 * first word, where a word more than the leaf takes, or a value `flag`
 * is left without, is refused in the option's place.
 */
function isReadWith(
	attempt: RefusedRun,
	at: number,
	flag: string,
): boolean {
	const { argv, stands, landing, leaf } = attempt;
	const first = stands[landing.read];
	if (!leaf || first === undefined || at < first) return true;
	const { valued } = attempt.options(landing.path);

	function takesNext(index: number): boolean {
		const token = argv[index] ?? '';
		return (
			!token.includes(VALUE_SIGN)
			&& valued.has(index === at ? flag : token)
		);
	}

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
 * Options near the refused one, dashes aside, or the same name under
 * other dashes. What was typed for the refused option is shown only
 * where the command landed on is wholly known and reads no secret.
 */
function flagSpellings(attempt: RefusedRun, at: number): Spelling[] {
	const { program, argv, landing } = attempt;
	const token = argv[at] ?? '';
	const name = flagName(token);
	const view = viewOf(attempt, landing.path);
	const { secrets, whole } = attempt.options(landing.path);
	const unsureAt = whole && secrets.size === 0 ? undefined : at;
	return [...view.names]
		.filter(
			flag =>
				flag !== name
				&& (undashed(flag) === undashed(name)
					|| isNear(undashed(name), undashed(flag)))
				&& isReadWith(attempt, at, flag),
		)
		.map(flag =>
			asTyped(
				[
					program,
					...argvShown(
						attempt,
						view,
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
 * An operand's word as a run reads it for one: behind a `--` where
 * `quoted`, or where it would read as an option or one of `verbs`.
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
 * An operand left out: its fill, else `<METAVAR>`, as for an empty fill
 * or a `--`, which no run can read as one.
 */
function filled(
	site: Leaf['operands'][number],
	known: Knowns,
): string[] {
	const { fill, verbs = [] } = known.get(siteKey(site.group)) ?? {};
	return fill === undefined || fill === '' || fill === OPTIONS_END
		? [`<${site.metavar}>`]
		: operandShown(site, operandWords(fill, verbs));
}

/**
 * The word `attempt` typed on the wrong side of an operand group's
 * verbs. An operand after its verb is read only for a leaf that takes
 * no word of its own and only where the innermost operand was left out:
 * elsewhere the word Optique refused cannot be told from here.
 */
function misplaced(attempt: RefusedRun): Misplaced | undefined {
	const { argv, stands, landing, leaf } = attempt;
	const site = landing.operands.at(-1);
	if (!site) return undefined;
	const { word: typed } = site;
	if (leaf) {
		const at = refusedAt(attempt);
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
		|| namedUnder(attempt.leaves, site.group, typed).length === 0
		? undefined
		: { kind: 'verb', at, site: { ...site, word: typed } };
}

function moved(
	attempt: RefusedRun,
	{ word, at, site }: Misplaced & { kind: 'operand' },
): Spelling {
	const { program, argv, stands, landing, verbs } = attempt;
	const typed = argvShown(attempt, viewOf(attempt, landing.path), argv);
	const left = landing.operands.filter(
		({ word: given }) => given === undefined,
	);

	function after(index: number, known: Knowns): string[] {
		const here = left.find(
			other => stands[groupNameAt(other)] === index,
		);
		if (!here) return [];
		return here === site
			? operandShown(site, operandWords(word, verbs))
			: filled(here, known);
	}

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
 * typed for an operand on the way stays, unless it is `verb`, typed in
 * an operand's place.
 */
function inFull(
	attempt: RefusedRun,
	found: readonly Pick<Leaf, 'path' | 'operands'>[],
	at: number,
	verb?: LandedOperand,
): Spelling[] {
	const words = new Set(attempt.stands);
	const options = attempt.argv
		.slice(0, at)
		.filter((_, i) => !words.has(i));
	const rest = attempt.argv.slice(at + 1);

	function typed(group: readonly string[]): string[] | undefined {
		const key = siteKey(group);
		const given = attempt.landing.operands.find(
			other => siteKey(other.group) === key,
		);
		return given?.word === undefined
			|| (verb && siteKey(verb.group) === key)
			? undefined
			: operandShown(given, operandWords(given.word, [], given.quoted));
	}

	const toward = found.map(({ path }) => path);

	return found.map(({ path, operands }) => ({
		sites: operands
			.filter(({ group }) => !typed(group))
			.map(({ group }) => group),
		spell: known =>
			[
				attempt.program,
				...shown(viewOf(attempt, path, toward), options),
				...path.flatMap((name, depth) => {
					const site = operands.find(
						({ group }) => group.length === depth + 1,
					);
					return site
						? [name, ...(typed(site.group) ?? filled(site, known))]
						: [name];
				}),
				...shown(viewOf(attempt, path, toward), rest),
			].join(' '),
	}));
}

/**
 * The commands the word `attempt` was refused at names, else those near
 * it; none for an option or a `--`, or under a leaf.
 */
export function commandsNear(
	attempt: RefusedRun,
): Pick<Leaf, 'path' | 'operands'>[] {
	const at = refusedAt(attempt);
	const word = at === undefined ? undefined : attempt.argv[at];
	if (word === undefined || isFlag(word)) return [];
	if (attempt.leaf || word === OPTIONS_END) return [];
	const named = attempt.leaves.filter(({ names }) =>
		names.includes(word),
	);
	return named.length > 0 ? named : nearCommands(attempt, word);
}

function spellingsOf(
	attempt: RefusedRun,
	wrong: Misplaced | undefined,
): Spelling[] {
	if (wrong?.kind === 'verb')
		return inFull(
			attempt,
			namedUnder(attempt.leaves, wrong.site.group, wrong.site.word),
			wrong.at,
			wrong.site,
		);
	if (wrong) return [moved(attempt, wrong)];
	const at = refusedAt(attempt);
	const word = at === undefined ? undefined : attempt.argv[at];
	if (at === undefined || word === undefined) return [];
	if (isFlag(word)) return flagSpellings(attempt, at);
	return inFull(attempt, commandsNear(attempt), at);
}

/**
 * What `attempt` was refused for, read once: the word on the wrong side
 * of an operand group's verbs, if any, and the command lines to try. A
 * spelling is written over what is `Known` of its `sites`, so no caller
 * can spell one without them.
 */
export function refusalOf(attempt: RefusedRun): {
	readonly wrong: Misplaced | undefined;
	readonly spellings: readonly Spelling[];
} {
	const wrong = misplaced(attempt);
	return { wrong, spellings: spellingsOf(attempt, wrong) };
}

/**
 * Command lines to try for what `attempt` was refused for: an option
 * near the refused one, every leaf the refused word names else those
 * near it, or a verb or operand typed on the wrong side put right. An
 * operand left out is filled from `known`, else shown as `<METAVAR>`.
 */
export function spellingsFor(
	attempt: RefusedRun,
	known: Knowns = NOTHING_KNOWN,
): string[] {
	return refusalOf(attempt).spellings.map(({ spell }) => spell(known));
}
