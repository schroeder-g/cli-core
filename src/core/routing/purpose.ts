import { flagsJson } from './json.ts';
import { HELP, JSON_OPTION } from '../argv.ts';
import type { ArgvReader, Reading } from '../argv.ts';
import type { Context } from '../command.ts';
import type { ProgramSpec, Purpose } from '../spec.ts';
import { asksDryRun } from './routed.ts';
import { asksCompletion } from '../surroundings.ts';

/**
 * Whether globals alone open the builder: on a terminal, unless a dry
 * run.
 */
export const opensBuilder = (
	read: ArgvReader,
	argv: readonly string[],
	onTerminal: boolean,
) => onTerminal && !asksDryRun(read.optionTokens(argv));

/**
 * The words `help` asks about, as `landing` walks them; none where
 * `help` does not lead `argv`'s words. Given `asides`, none either
 * where `argv` holds an option beside them and the globals: that one
 * is help's to refuse.
 */
export const helpWords = (
	read: ArgvReader,
	argv: readonly string[],
	asides?: readonly string[],
): string[] | undefined => {
	const [lead, ...words] =
		asides === undefined
			? read.landed(argv)
			: read.plainWords(argv.filter(token => !asides.includes(token)));
	return lead === HELP ? words : undefined;
};

/**
 * `help [<command path>] --json`'s path, where `argv` asks it: `--json`
 * a flag, `help` its lead word, and no option help does not take, which
 * is help's to refuse.
 */
const describedPath = (
	read: ArgvReader,
	argv: readonly string[],
	valued: ReadonlySet<string>,
): string[] | undefined =>
	flagsJson(argv, valued)
		? helpWords(read, argv, [JSON_OPTION])
		: undefined;

/**
 * A completion request's command and shell, and the words after them,
 * the last the one being completed; none for an argv that asks none.
 */
export const completionOf = (argv: readonly string[]) =>
	asksCompletion(argv)
		? { shell: argv.slice(0, 2), words: argv.slice(2) }
		: undefined;

/**
 * What routing reads of a program: the reader of an argv before any
 * route loads, the leaf that opens the builder, and whether a screen
 * opens in its place.
 */
interface Routing<C extends Context, S> {
	readonly reader: Reading;
	readonly builderLeaf: string;
	readonly spec: Pick<ProgramSpec<C, unknown, S>, 'screen'>;
}

/** What an argv asks of the commands its words name, and the words. */
interface Purposed {
	readonly purpose: Purpose;
	readonly words: readonly string[];
}

/**
 * What `argv`'s words ask of the commands they name, and the words,
 * read by `read`; a description's path by the program's own reader.
 */
export function purposeOf<C extends Context, S>(
	{ reader, builderLeaf, spec }: Routing<C, S>,
	argv: readonly string[],
	onTerminal: boolean,
	read: ArgvReader = reader.read,
): Purposed {
	const completion = completionOf(argv);
	if (completion !== undefined) {
		const { words: typed } = completion;
		return {
			purpose: 'complete',
			words: helpWords(read, typed) ?? read.landed(typed),
		};
	}
	const asked = describedPath(reader.read, argv, reader.valued);
	if (asked !== undefined) return { purpose: 'describe', words: asked };
	const help = helpWords(read, argv);
	if (help !== undefined) return { purpose: 'help', words: help };
	const words = read.landed(argv);
	const [head] = words;
	if (read.wantsHelp(argv)) return { purpose: 'help', words };
	if (head === builderLeaf)
		return { purpose: 'builder', words: words.slice(1) };
	if (
		head === undefined
		&& spec.screen === undefined
		&& opensBuilder(read, argv, onTerminal)
	)
		return { purpose: 'builder', words };
	return { purpose: 'run', words };
}
