import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { message, text } from '@optique/core/message';
import type { Message } from '@optique/core/message';
import {
	map,
	optional,
	WithDefaultError,
	withDefault,
} from '@optique/core/modifiers';
import type { FluentParser } from '@optique/core/modifiers';
import type { NonEmptyString } from '@optique/core/nonempty';
import { option } from '@optique/core/primitives';
import type { OptionName } from '@optique/core/usage';
import { string } from '@optique/core/valueparser';
import type { ValueParserResult } from '@optique/core/valueparser';

import { Refusal } from '../core/errors.ts';
import { stdinOnce } from '../core/stdin.ts';
import type { Streams } from '../core/streams.ts';
import { runStreamsIn } from '../core/terminal.ts';
import type { Environment } from '../core/xdg.ts';
import { overriding } from './copy.ts';

const FROM_STDIN = '-';

const DEFAULT_TEXT_METAVAR = 'TEXT';

// Where neither VISUAL nor EDITOR is set, as git falls back.
const FALLBACK_EDITOR = 'vi';

const IN_EDITOR = Symbol('in the editor');

const ABSENT_BY_DEFAULT: TextAbsence = 'when-read';

const EDITOR_DEFAULT = message`${text('the editor, on a terminal')}`;

type TextAbsence = 'editor' | 'when-read' | 'required';

/** What a text option reads its text from when the leaf runs. */
export interface TextSource extends Pick<Streams, 'stdin' | 'stdout'> {
	/**
	 * The variables `$VISUAL` and `$EDITOR` are read from and the editor
	 * runs with; the process's by default.
	 */
	readonly env?: Environment;
}

/**
 * A text option's value: the text, trimmed, read when awaited with the
 * run's context, never while the command line parses. `given` tells
 * whether the flag was on the line.
 */
export type TextReader = ((source: TextSource) => Promise<string>) & {
	readonly given: boolean;
};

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
	/**
	 * When the flag is absent: `'editor'` refuses at the parse off a
	 * terminal, `'when-read'`, the default, refuses only once read, and
	 * `'required'` opens no editor and is Optique's missing option.
	 */
	readonly absent?: TextAbsence;
}

const offTerminal = (flag: OptionName): string =>
	`${flag} is needed off a terminal: ${flag} <text>, or ${flag} - to read it from stdin`;

async function edited(
	flag: OptionName,
	suffix: string,
	env: Environment,
): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), 'text-'));
	const file = join(dir, `${flag.replace(/^-+/, '')}${suffix}`);

	// Ctrl-C is the editor's; the run outlives it to remove the file.
	const ignoreInterrupt = () => {};

	process.on('SIGINT', ignoreInterrupt);
	try {
		await writeFile(file, '');
		// An empty VISUAL defers to EDITOR, as an unset one does.
		const editor = env.VISUAL || env.EDITOR || FALLBACK_EDITOR;
		// Only a shell splits an editor's own arguments (`code --wait`).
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
		process.off('SIGINT', ignoreInterrupt);
		await rm(dir, { recursive: true, force: true });
	}
}

const onTerminal = ({
	stdin,
	stdout,
}: Pick<Streams, 'stdin' | 'stdout'>): boolean =>
	stdin.isTTY === true && stdout.isTTY === true;

const readerOf =
	(flag: OptionName, suffix: string) =>
	(given: string | typeof IN_EDITOR): TextReader =>
		Object.assign(
			async (source: TextSource) => {
				if (given === IN_EDITOR && !onTerminal(source))
					throw new Refusal(offTerminal(flag));
				const read = (
					given === IN_EDITOR
						? await edited(flag, suffix, source.env ?? process.env)
						: given === FROM_STDIN
							? await stdinOnce(source.stdin, `${flag} -`)
							: given
				).trim();
				if (read === '') throw new Refusal(`${flag} is empty`);
				return read;
			},
			{ given: given !== IN_EDITOR },
		);

const flagged = (
	flag: OptionName,
	{ description, metavar = DEFAULT_TEXT_METAVAR }: TextOptions,
) => option(flag, string({ metavar }), { description });

/**
 * `given`, or where its words are absent, the editor's reader as
 * `absent` asks; a run's parse judges the terminal by the run's
 * streams.
 */
function whenAbsent<S>(
	given: FluentParser<'sync', TextReader, S>,
	absent: TextAbsence,
	inEditor: () => TextReader,
	neededOffTerminal: string,
): FluentParser<'sync', TextReader, unknown> {
	if (absent === 'required') return given;
	if (absent === 'when-read')
		return map(optional(given), read => read ?? inEditor());
	const editing = withDefault(given, inEditor, {
		message: EDITOR_DEFAULT,
	});
	const refusing = withDefault(
		given,
		() => {
			throw new WithDefaultError(message`${text(neededOffTerminal)}`);
		},
		{ message: EDITOR_DEFAULT },
	);
	return overriding(editing, {
		complete: (state, exec) => {
			const streams = runStreamsIn(state);
			return (
				streams === undefined || onTerminal(streams)
					? editing
					: refusing
			).complete(state, exec);
		},
	});
}

/**
 * A text option: inline, `-` for stdin, or absent on a terminal written
 * in `$VISUAL`, `$EDITOR` or `vi`, as `absent` asks. Only one text
 * reads a run's stdin, and an empty text is refused.
 */
export const textOption = (
	flag: OptionName,
	options: TextOptions,
): FluentParser<'sync', TextReader, unknown> => {
	const reader = readerOf(flag, options.suffix ?? '');
	return whenAbsent(
		map(flagged(flag, options), given => reader(given)),
		options.absent ?? ABSENT_BY_DEFAULT,
		() => reader(IN_EDITOR),
		offTerminal(flag),
	);
};

/**
 * A text option that may be left out: `undefined` when absent, else
 * read as `textOption` reads a given text.
 */
export const optionalTextOption = (
	flag: OptionName,
	options: Omit<TextOptions, 'absent'>,
): FluentParser<'sync', TextReader | undefined, TextState> => {
	const reader = readerOf(flag, options.suffix ?? '');
	return map(optional(flagged(flag, options)), given =>
		given === undefined ? undefined : reader(given),
	);
};
