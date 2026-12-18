import { COMPLETION, isGlobal, isKept } from '../argv.ts';
import type { ArgvReader, DeclaredGlobals } from '../argv.ts';
import {
	commandAt,
	landing,
	membersOf,
	namesOf,
} from '../tree/landing.ts';
import { nameOf } from '../command.ts';
import type { CommandParser, Context } from '../command.ts';
import { Refusal } from '../errors.ts';
import { landedAt } from '../landed.ts';
import { leavesOf, isUnder } from '../tree/leaves.ts';
import { routedOf } from './routed.ts';
import type {
	LandedWord,
	Fallback,
	FallbackNote,
	OperandSite,
	Rewrite,
} from '../spec.ts';
import type { ProgramRun } from '../run.ts';
import { suggesting } from '../surroundings.ts';

/** A run's argv in another's place, or the note its refusal ends on. */
export type FellBack =
	| { readonly argv: string[] }
	| { readonly note: FallbackNote<unknown> };

/** What a fallback reads of a run beside its argv. */
export interface FallbackRun<C extends Context, S = undefined> {
	readonly commands: readonly CommandParser<C>[];
	readonly read: ArgvReader;
	readonly valued: ReadonlySet<string>;
	readonly globals: DeclaredGlobals | undefined;
	readonly builderLeaf: string;
	readonly onTerminal: boolean;
	/** The context the lookup gets; a `Refusal` it throws is a note. */
	readonly context: () => C;
	/** The run each of the fallback's hooks is handed. */
	readonly run: ProgramRun<S>;
}

/** Where in an argv a looked-up word stands, and the word after it. */
interface Span {
	/** The word's index. */
	readonly at: number;
	/**
	 * The landed word after it, none where no word follows or where it is
	 * the word being completed.
	 */
	readonly next: LandedWord | undefined;
}

/** The word a fallback looks up in `argv`, where it stands and why. */
interface Reached {
	readonly word: string;
	readonly span: Span;
	readonly site: OperandSite;
}

/** The verbs of the group `group` names among `commands`. */
const verbsOf = <C extends Context>(
	group: string,
	commands: readonly CommandParser<C>[],
): readonly CommandParser<C>[] => {
	const found = commandAt(commands, [group]);
	return (found ? membersOf(found) : undefined) ?? [];
};

/**
 * Whether the root answers `word` itself: a command of its own, or a
 * kept word.
 */
export const isRootWord = <C extends Context>(
	{
		commands,
		builderLeaf,
	}: Pick<FallbackRun<C>, 'commands' | 'builderLeaf'>,
	word: string,
): boolean =>
	isKept(word, builderLeaf)
	|| commands.some(command => namesOf(command).includes(word));

/** Whether `word` is a root word or a verb's name. */
function taken<C extends Context, S>(
	{ group }: Pick<Fallback<C>, 'group'>,
	fallbackRun: FallbackRun<C, S>,
	word: string,
): boolean {
	return (
		isRootWord(fallbackRun, word)
		|| verbsOf(group, fallbackRun.commands).some(
			verb => nameOf(verb) === word,
		)
	);
}

// `completion <shell>` or the builder leaf's name opens a fallback's argv.
function leadOf(
	completing: boolean,
	head: string | undefined,
	builderLeaf: string,
): number {
	if (completing) return 2;
	return head === builderLeaf ? 1 : 0;
}

function purposeOf(
	completing: boolean,
	lead: number,
	read: ArgvReader,
	argv: readonly string[],
): OperandSite['purpose'] {
	if (completing) return 'complete';
	if (lead === 1) return 'builder';
	return read.wantsHelp(argv) ? 'help' : 'run';
}

function reachedAt<C extends Context, S>(
	fallback: Pick<Fallback<C>, 'group'>,
	fallbackRun: FallbackRun<C, S>,
	argv: readonly string[],
): Reached | undefined {
	const at = landedAt(argv, fallbackRun.valued);
	const words = at.map(index => argv[index] ?? '');
	const [head] = words;
	const completing = head === COMPLETION;
	const lead = leadOf(completing, head, fallbackRun.builderLeaf);
	const word = words[lead];
	const index = at[lead];
	if (
		word === undefined
		|| index === undefined
		|| argv[index] === '--'
		|| (completing && lead === words.length - 1)
		|| taken(fallback, fallbackRun, word)
	)
		return undefined;
	const purpose = purposeOf(completing, lead, fallbackRun.read, argv);
	// One computation with the routed view's, so the two never disagree.
	const { screens, landed } = routedOf({
		argv,
		commands: fallbackRun.commands,
		reader: { read: fallbackRun.read, valued: fallbackRun.valued },
		builderLeaf: fallbackRun.builderLeaf,
		purpose,
		onTerminal: fallbackRun.onTerminal,
	});
	const after = landed.find(landedWord => landedWord.at > index);
	const next =
		completing && after?.at === argv.length - 1 ? undefined : after;
	return {
		word,
		span: { at: index, next },
		site: {
			next: next?.word,
			purpose,
			onTerminal: fallbackRun.onTerminal,
			screens,
		},
	};
}

/**
 * The words read as a command where the operand of the group at `group`
 * goes: its verbs and every leaf below it, aliases too.
 */
export const wordsBelow = <C extends Context>(
	commands: readonly CommandParser<C>[],
	group: readonly string[],
): string[] => {
	const found = commandAt(commands, group);
	const verbs = (found ? membersOf(found) : undefined) ?? [];
	return [
		...new Set([
			...verbs.flatMap(namesOf),
			...leavesOf(commands).flatMap(leaf =>
				isUnder(leaf, group) ? leaf.names : [],
			),
		]),
	];
};

// The next word's indexes, a `--` that quotes it among them.
const indexesOf = ({ at, quoted }: LandedWord): number[] =>
	quoted ? [at - 1, at] : [at];

const operandOf = (
	word: string,
	quoted: readonly string[],
): string[] =>
	word.startsWith('-') || quoted.includes(word) ? ['--', word] : [word];

/**
 * `argv` with the word at `span.at` replaced by the group's name and
 * `words`, the first behind a `--` where it starts with `-` or names a
 * verb or a leaf below the group, which unquoted is refused as one;
 * under `consumesNext`, the entry at `span.next` dropped too.
 */
function rewritten<C extends Context>(
	{ group }: Pick<Fallback<C>, 'group'>,
	commands: readonly CommandParser<C>[],
	argv: readonly string[],
	span: Span,
	{ words, consumesNext }: Rewrite,
): string[] {
	const quoted = wordsBelow(commands, [group]);
	const { next } = span;
	const dropped = consumesNext !== true || !next ? [] : indexesOf(next);
	const [first, ...rest] = words;
	const operand = first === undefined ? [] : operandOf(first, quoted);
	return [
		...argv.slice(0, span.at),
		group,
		...operand,
		...rest,
		...argv
			.slice(span.at + 1)
			.filter((_, i) => !dropped.includes(span.at + 1 + i)),
	];
}

/** The first option opening `argv` that is no global, past the globals. */
function optionFirst(
	argv: readonly string[],
	valued: ReadonlySet<string>,
	globals: DeclaredGlobals | undefined,
): string | undefined {
	for (let at = 0; at < argv.length; at++) {
		const token = argv[at] ?? '';
		if (token === '--' || !token.startsWith('-')) return undefined;
		if (!isGlobal(token, globals)) return token;
		if (valued.has(token)) at++;
	}
	return undefined;
}

/**
 * What `complete` answers for `word` and the word after it by the
 * request's deadline, a bare list of words as their rewrite.
 */
async function completedPast<C extends Context, S>(
	{ complete }: Pick<Fallback<C, unknown, S>, 'complete'>,
	word: string,
	run: ProgramRun<S>,
	next: string | undefined,
): Promise<Rewrite | undefined> {
	if (!complete) return undefined;
	const { around, end } = suggesting();
	try {
		if (Date.now() >= around.deadline) return undefined;
		const answer = await around
			.shared(async within => complete(word, within, run, next))
			.catch(() => {});
		if (answer === undefined) return undefined;
		return 'words' in answer ? answer : { words: answer };
	} finally {
		end();
	}
}

/**
 * Where `fallback` takes `argv`: to the argv its lookup's words give,
 * to a note for the refusal the run ends on, or nowhere.
 */
export async function fallenBack<C extends Context, S>(
	fallback: Fallback<C, unknown, S>,
	fallbackRun: FallbackRun<C, S>,
	argv: readonly string[],
): Promise<FellBack | undefined> {
	const reached = reachedAt(fallback, fallbackRun, argv);
	if (!reached) {
		const word =
			argv[0] === COMPLETION
				? undefined
				: optionFirst(argv, fallbackRun.valued, fallbackRun.globals);
		return word === undefined
			? undefined
			: {
					note: {
						kind: 'option',
						word,
						longForm: [fallback.group, '--', word],
					},
				};
	}
	const { word, span, site } = reached;

	const into = (rewrite: Rewrite) =>
		rewritten(fallback, fallbackRun.commands, argv, span, rewrite);

	// A rewrite that consumes the next word where there is none.
	const short = ({ consumesNext }: Rewrite) =>
		consumesNext === true && !span.next;

	if (site.purpose === 'complete') {
		const rewrite = await completedPast(
			fallback,
			word,
			fallbackRun.run,
			site.next,
		);
		return !rewrite || short(rewrite)
			? undefined
			: { argv: into(rewrite) };
	}
	let ctx: C;
	try {
		ctx = fallbackRun.context();
	} catch (error) {
		if (!(error instanceof Refusal)) throw error;
		return {
			note: {
				kind: 'unread',
				word,
				unread: { refused: error.message },
				longForm: into({ words: [word] }),
				purpose: site.purpose,
			},
		};
	}
	const looked = await fallback.lookup(
		word,
		ctx,
		site,
		fallbackRun.run,
	);
	if ('words' in looked) {
		if (short(looked))
			throw new Error(
				`the ${fallback.group} fallback's lookup of ${word} consumes the word after it, and none follows`,
			);
		return { argv: into(looked) };
	}
	if ('none' in looked) return undefined;
	return {
		note: {
			kind: 'unread',
			word,
			unread: looked.unread,
			longForm: into({ words: [word] }),
			purpose: site.purpose,
		},
	};
}

/**
 * Throws unless `fallback` names one of `commands`' operand groups, as
 * the program `name` is defined.
 */
export function assertFallback<C extends Context>(
	name: string,
	fallback: Pick<Fallback<C>, 'group'> | undefined,
	commands: readonly CommandParser<C>[],
): void {
	if (
		fallback
		&& landing(commands, [fallback.group]).operands.length !== 1
	)
		throw new Error(
			`${name}'s fallback, ${fallback.group}, names none of its operand groups`,
		);
}
