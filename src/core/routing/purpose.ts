import { flagsJson } from './json.ts';
import { HELP, JSON_OPTION } from '../argv.ts';
import type { ArgvReader } from '../argv.ts';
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
export const describedPath = (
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
