import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Message } from '@optique/core/message';
import { map, optional } from '@optique/core/modifiers';
import type { FluentParser } from '@optique/core/modifiers';
import type { NonEmptyString } from '@optique/core/nonempty';
import { option } from '@optique/core/primitives';
import type { OptionName } from '@optique/core/usage';
import { string } from '@optique/core/valueparser';
import type { ValueParserResult } from '@optique/core/valueparser';

import { Refusal } from '../core/errors.ts';
import { stdinText } from '../core/stdin.ts';
import type { InputStream, Streams } from '../core/streams.ts';

const FROM_STDIN = '-';

const DEFAULT_TEXT_METAVAR = 'TEXT';

// Where neither VISUAL nor EDITOR is set, as git falls back.
const FALLBACK_EDITOR = 'vi';

const IN_EDITOR = Symbol('in the editor');

/** What a text option reads its text from when the leaf runs. */
export interface TextSource extends Pick<Streams, 'stdin' | 'stdout'> {
	/**
	 * The variables `$VISUAL` and `$EDITOR` are read from and the editor
	 * runs with; the process's by default.
	 */
	readonly env?: Readonly<Record<string, string | undefined>>;
}

/**
 * A text option's value: the text, trimmed, read when awaited with the
 * run's context, never while the command line parses.
 */
export type TextReader = (source: TextSource) => Promise<string>;

/** What a text option's parser keeps while it parses. */
export type TextState =
	| [ValueParserResult<string> | undefined]
	| undefined;

export interface TextOptions {
	readonly description: Message;
	/** `TEXT` by default. */
	readonly metavar?: NonEmptyString;
	/**
	 * The suffix of the file the editor opens, such as `.md`, which an
	 * editor reads as the file's kind; none by default.
	 */
	readonly suffix?: string;
}

// Each stream a run reads, so a second text asking for the same stdin
// is refused rather than read as empty.
const drained = new WeakSet<InputStream>();

const offTerminal = (flag: OptionName): string =>
	`${flag} is needed off a terminal: ${flag} <text>, or ${flag} - to read it from stdin`;

async function fromStdin(
	flag: OptionName,
	stdin: InputStream,
): Promise<string> {
	if (drained.has(stdin))
		throw new Refusal(
			`only one text may read stdin: ${flag} - is the second`,
		);
	drained.add(stdin);
	return stdinText(stdin);
}

async function edited(
	flag: OptionName,
	suffix: string,
	env: Readonly<Record<string, string | undefined>>,
): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), 'text-'));
	const file = join(dir, `${flag.replace(/^-+/, '')}${suffix}`);

	// Ctrl-C reaches the editor, which owns the terminal, and the run
	// outlives it to remove the file.
	const held = () => {};

	process.on('SIGINT', held);
	try {
		await writeFile(file, '');
		// An empty VISUAL defers to EDITOR, as an unset one does.
		const editor = env.VISUAL || env.EDITOR || FALLBACK_EDITOR;
		// The editor may carry its own arguments (`code --wait`), which
		// only a shell splits as they were written.
		const code = await Bun.spawn(
			['sh', '-c', `${editor} "$1"`, 'sh', file],
			{ env: { ...env }, stdio: ['inherit', 'inherit', 'inherit'] },
		).exited;
		if (code !== 0)
			throw new Refusal(
				`${editor} exited ${code}, so no ${flag} was written`,
			);
		const written = await readFile(file, 'utf8');
		if (written.trim() === '')
			throw new Refusal(`${flag} is empty: ${editor} saved no text`);
		return written;
	} finally {
		process.off('SIGINT', held);
		await rm(dir, { recursive: true, force: true });
	}
}

const onTerminal = ({ stdin, stdout }: TextSource): boolean =>
	stdin.isTTY === true && stdout.isTTY === true;

const readerOf =
	(flag: OptionName, suffix: string) =>
	(given: string | typeof IN_EDITOR): TextReader =>
	async source => {
		if (given === IN_EDITOR && !onTerminal(source))
			throw new Refusal(offTerminal(flag));
		const read = (
			given === IN_EDITOR
				? await edited(flag, suffix, source.env ?? process.env)
				: given === FROM_STDIN
					? await fromStdin(flag, source.stdin)
					: given
		).trim();
		if (read === '') throw new Refusal(`${flag} is empty`);
		return read;
	};

const given = (
	flag: OptionName,
	{ description, metavar = DEFAULT_TEXT_METAVAR }: TextOptions,
) => optional(option(flag, string({ metavar }), { description }));

/**
 * A text option: inline (`--note TEXT`), from stdin (`--note -`), or,
 * absent on a terminal, written in `$VISUAL`, then `$EDITOR`, then
 * `vi`, opened on a temporary file; absent off one, a `Refusal` naming
 * both forms. Its value reads the text when awaited with the run's
 * context. One text alone reads a run's stdin, and an empty text is
 * refused.
 */
export const textOption = (
	flag: OptionName,
	options: TextOptions,
): FluentParser<'sync', TextReader, TextState> => {
	const reader = readerOf(flag, options.suffix ?? '');
	return map(given(flag, options), text => reader(text ?? IN_EDITOR));
};

/**
 * A text option that may be left out: `undefined` when absent, else
 * read as `textOption` reads a given text.
 */
export const optionalTextOption = (
	flag: OptionName,
	options: TextOptions,
): FluentParser<'sync', TextReader | undefined, TextState> => {
	const reader = readerOf(flag, options.suffix ?? '');
	return map(given(flag, options), text =>
		text === undefined ? undefined : reader(text),
	);
};
