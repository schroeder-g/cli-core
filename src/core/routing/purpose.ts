import { flagsJson } from './json.ts';
import { HELP, JSON_OPTION } from '../argv.ts';
import type { ArgvReader, Reading } from '../argv.ts';
import type { Context } from '../command.ts';
import type { ProgramSpec, Purpose } from '../spec.ts';
import { asksDryRun } from './routed.ts';
import { asksCompletion } from '../surroundings.ts';

/** Whether an argv of globals alone opens the builder. */
export const opensBuilder = (
	read: ArgvReader,
	argv: readonly string[],
	onTerminal: boolean,
) => onTerminal && !asksDryRun(read.optionTokens(argv));

/**
 * The words `help` asks about, as `landing` walks them; none where
 * `help` does not lead. With `asides`, also none where `argv` holds an
 * option other than them and the globals, which help refuses itself.
 */
export const helpWords = (
	read: ArgvReader,
	argv: readonly string[],
	asides?: readonly string[],
): string[] | undefined => {
	const [lead, ...words] = asides
		? read.plainWords(argv.filter(token => !asides.includes(token)))
		: read.landed(argv);
	return lead === HELP ? words : undefined;
};

/**
 * The path `help [<command path>] --json` asks about, if `argv` asks
 * it.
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
 * `shell` holds `completion` and the shell; the last of `words` is the
 * one being completed.
 */
export const completionOf = (argv: readonly string[]) =>
	asksCompletion(argv)
		? { shell: argv.slice(0, 2), words: argv.slice(2) }
		: undefined;

/**
 * `reading` reads an argv before any route loads; a `spec.screen` opens
 * in the builder's place.
 */
interface Routing<C extends Context, S> {
	readonly reading: Reading;
	readonly builderLeaf: string;
	readonly spec: Pick<ProgramSpec<C, unknown, S>, 'screen'>;
}

interface Purposed {
	readonly purpose: Purpose;
	readonly words: readonly string[];
}

/** A description's path is read by the program's own reader, not `read`. */
export function purposeOf<C extends Context, S>(
	{ reading, builderLeaf, spec }: Routing<C, S>,
	argv: readonly string[],
	onTerminal: boolean,
	read: ArgvReader = reading.read,
): Purposed {
	const completion = completionOf(argv);
	if (completion) {
		const { words: typed } = completion;
		return {
			purpose: 'complete',
			words: helpWords(read, typed) ?? read.landed(typed),
		};
	}
	const asked = describedPath(reading.read, argv, reading.valued);
	if (asked) return { purpose: 'describe', words: asked };
	const help = helpWords(read, argv);
	if (help) return { purpose: 'help', words: help };
	const words = read.landed(argv);
	const [head] = words;
	if (read.wantsHelp(argv)) return { purpose: 'help', words };
	if (head === builderLeaf)
		return { purpose: 'builder', words: words.slice(1) };
	if (
		head === undefined
		&& !spec.screen
		&& opensBuilder(read, argv, onTerminal)
	)
		return { purpose: 'builder', words };
	return { purpose: 'run', words };
}
