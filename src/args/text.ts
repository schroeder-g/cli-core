import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineTraits } from '@optique/core/extension';
import { message, text } from '@optique/core/message';
import type { Message } from '@optique/core/message';
import { map, multiple, optional } from '@optique/core/modifiers';
import type { FluentParser } from '@optique/core/modifiers';
import type { NonEmptyString } from '@optique/core/nonempty';
import { argument, option } from '@optique/core/primitives';
import type { OptionName } from '@optique/core/usage';
import { string } from '@optique/core/valueparser';
import type { ValueParserResult } from '@optique/core/valueparser';

import { Refusal } from '../core/errors.ts';
import { stdinOnce } from '../core/stdin.ts';
import type { Streams } from '../core/streams.ts';
import { interactive, runStreamsIn } from '../core/terminal.ts';
import type { Environment } from '../core/xdg.ts';
import { overriding } from './copy.ts';

const FROM_STDIN = '-';

const DEFAULT_TEXT_METAVAR = 'TEXT';

// Where neither VISUAL nor EDITOR is set, as git falls back.
const FALLBACK_EDITOR = 'vi';

const IN_EDITOR = Symbol('in the editor');

const ABSENT_BY_DEFAULT: TextAbsence = 'editor';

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
	 * When the flag is absent: `'editor'`, the default, refuses at the
	 * parse unless stdin, stdout and stderr are all terminals, the run's
	 * or, outside a run, the process's; `'when-read'` refuses only once
	 * read, and `'required'` opens no editor and is Optique's missing
	 * option.
	 */
	readonly absent?: TextAbsence;
}

export interface TextArgumentOptions {
	readonly metavar: NonEmptyString;
	readonly description: Message;
	/** As a text option's, for its words. */
	readonly absent?: TextAbsence;
	/** `'one'` word, the default, or the `'rest'` of the words. */
	readonly words?: 'one' | 'rest';
	/** As a text option's. */
	readonly suffix?: string;
}

/** What a text is called in its refusals, and its editor's file. */
interface Naming {
	readonly name: string;
	readonly neededOffTerminal: string;
	readonly file: string;
}

const flagNaming = (flag: OptionName, suffix: string): Naming => ({
	name: flag,
	neededOffTerminal: `${flag} is needed off a terminal: ${flag} <text>, or ${flag} - to read it from stdin`,
	file: `${flag.replace(/^-+/, '')}${suffix}`,
});

const argumentNaming = (metavar: string, suffix: string): Naming => ({
	name: metavar,
	neededOffTerminal: `${metavar} is needed off a terminal: the text, or - to read it from stdin`,
	file: `${
		metavar
			.toLowerCase()
			.replace(/[^\p{L}\p{N}]+/gu, '-')
			.replace(/^-|-$/g, '') || 'text'
	}${suffix}`,
});

async function edited(
	{ name, file: fileName }: Naming,
	env: Environment,
): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), 'text-'));
	const file = join(dir, fileName);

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
				`${editor} exited ${code}, so no ${name} was written`,
			);
		const written = await readFile(file, 'utf8');
		if (written.trim() === '')
			throw new Refusal(`${name} is empty: ${editor} saved no text`);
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
	(named: Naming) =>
	(given: string | typeof IN_EDITOR): TextReader =>
		Object.assign(
			async (source: TextSource) => {
				if (given === IN_EDITOR && !onTerminal(source))
					throw new Refusal(named.neededOffTerminal);
				const read = (
					given === IN_EDITOR
						? await edited(named, source.env ?? process.env)
						: given === FROM_STDIN
							? await stdinOnce(source.stdin, `${named.name} -`)
							: given
				).trim();
				if (read === '') throw new Refusal(`${named.name} is empty`);
				return read;
			},
			{ given: given !== IN_EDITOR },
		);

const flagged = (
	flag: OptionName,
	{ description, metavar = DEFAULT_TEXT_METAVAR }: TextOptions,
) => option(flag, string({ metavar }), { description });

/**
 * `read`, refused at the parse where absent unless stdin, stdout and
 * stderr are all terminals: a run's streams, or outside a run the
 * process's.
 */
function editorOnTerminal<S>(
	read: FluentParser<'sync', TextReader, S>,
	named: Naming,
): FluentParser<'sync', TextReader, S> {
	const judged = overriding(read, {
		complete: (state, exec) => {
			const result = read.complete(state, exec);
			if (
				!result.success
				|| result.value.given
				|| interactive(runStreamsIn(state) ?? process)
			)
				return result;
			return {
				success: false,
				error: message`${text(named.neededOffTerminal)}`,
			};
		},
		getDocFragments: (state, upper) => {
			const page = read.getDocFragments(state, upper);
			return overriding(page, {
				fragments: page.fragments.map(fragment =>
					fragment.type === 'entry'
						? { ...fragment, default: EDITOR_DEFAULT }
						: fragment,
				),
			});
		},
	});
	// Without it, Optique hands a mapped field's state no annotations.
	defineTraits(judged, { inheritsAnnotations: true });
	return judged;
}

/**
 * `given`, or where its words are absent, the editor's reader as
 * `absent` asks.
 */
function whenAbsent<S>(
	given: FluentParser<'sync', TextReader, S>,
	absent: TextAbsence,
	named: Naming,
): FluentParser<'sync', TextReader, unknown> {
	if (absent === 'required') return given;
	const read = map(
		optional(given),
		reader => reader ?? readerOf(named)(IN_EDITOR),
	);
	return absent === 'editor' ? editorOnTerminal(read, named) : read;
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
	const named = flagNaming(flag, options.suffix ?? '');
	const reader = readerOf(named);
	return whenAbsent(
		map(flagged(flag, options), given => reader(given)),
		options.absent ?? ABSENT_BY_DEFAULT,
		named,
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
	const reader = readerOf(flagNaming(flag, options.suffix ?? ''));
	return map(optional(flagged(flag, options)), given =>
		given === undefined ? undefined : reader(given),
	);
};

/**
 * A positional text, read as `textOption` reads its flag's: one word,
 * or the rest of the words joined by spaces, `-` alone reading stdin.
 */
export const textArgument = ({
	metavar,
	description,
	absent = ABSENT_BY_DEFAULT,
	words = 'one',
	suffix = '',
}: TextArgumentOptions): FluentParser<'sync', TextReader, unknown> => {
	const named = argumentNaming(metavar, suffix);
	const reader = readerOf(named);
	const word = argument(string({ metavar }), { description });
	const given: FluentParser<'sync', TextReader, unknown> =
		words === 'one'
			? map(word, read => reader(read))
			: map(multiple(word, { min: 1 }), read => reader(read.join(' ')));
	return whenAbsent(given, absent, named);
};
