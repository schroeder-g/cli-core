import { afterAll, describe, expect, test } from 'bun:test';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Refusal } from '../../core/errors.ts';
import type { Environment } from '../../core/xdg.ts';
import {
	capture,
	screen,
	stdin,
	terminal,
} from '../../testing/streams.ts';
import {
	formatMessage,
	message,
	object,
	optionalTextOption,
	parse,
	textOption,
} from '../index.ts';
import type { Parser, TextSource } from '../index.ts';

const NOTE = { description: message`The note.` };

const OFF_TERMINAL =
	'--note is needed off a terminal: --note <text>, or --note - to read it from stdin';

const dir = mkdtempSync(join(tmpdir(), 'cli-text-'));

const note = object({ note: textOption('--note', NOTE) });

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

const parsed = async <T>(
	parser: Parser<'sync', T, unknown>,
	argv: readonly string[],
) => {
	const result = await parse(parser, argv);
	if (!result.success)
		throw new Error(formatMessage(result.error, { colors: false }));
	return result.value;
};

const piped = (...lines: string[]): TextSource => ({
	stdin: stdin({ tty: false, lines }),
	stdout: capture(),
});

/** A terminal whose editor `env` names. */
const typing = (env: Environment): TextSource => ({
	stdin: terminal(),
	stdout: screen(),
	env: { PATH: process.env.PATH, ...env },
});

const refusedBy = async (read: Promise<unknown>) => {
	try {
		await read;
	} catch (error) {
		if (error instanceof Refusal) return error.message;
		throw error;
	}
	throw new Error('nothing was refused');
};

describe('textOption', () => {
	test('takes the text inline, trimmed', async () => {
		const { note: read } = await parsed(note, ['--note', ' a note \n']);
		expect(await read(piped())).toBe('a note');
	});

	test('reads stdin to its end for -, trimmed', async () => {
		const { note: read } = await parsed(note, ['--note', '-']);
		expect(await read(piped('from stdin', 'two lines', ''))).toBe(
			'from stdin\ntwo lines',
		);
	});

	test('parses to a reader, the text unread and an absent one not judged', async () => {
		for (const argv of [[], ['--note', '-'], ['--note', 'inline']])
			expect((await parsed(note, argv)).note).toBeFunction();
	});

	test('tells by given whether the flag was on the line', async () => {
		for (const [argv, given] of [
			[['--note', 'inline'], true],
			[['--note', '-'], true],
			[[], false],
		] as const)
			expect((await parsed(note, argv)).note.given).toBe(given);
	});

	test('refuses an empty text', async () => {
		for (const argv of [
			['--note', ''],
			['--note', '  \n'],
		]) {
			const { note: read } = await parsed(note, argv);
			expect(await refusedBy(read(piped()))).toBe('--note is empty');
		}
		const { note: fromStdin } = await parsed(note, ['--note', '-']);
		expect(await refusedBy(fromStdin(piped()))).toBe('--note is empty');
	});

	test('absent off a terminal, refuses naming both forms', async () => {
		const { note: read } = await parsed(note, []);
		for (const source of [
			piped(),
			{ stdin: terminal(), stdout: capture() },
			{ stdin: stdin({ tty: false }), stdout: screen() },
		])
			expect(await refusedBy(read(source))).toBe(OFF_TERMINAL);
	});

	test('absent on a terminal, opens $EDITOR on a file with the suffix and reads what it saved', async () => {
		const parser = object({
			note: textOption('--note', { ...NOTE, suffix: '.md' }),
		});
		const { note: read } = await parsed(parser, []);
		const path = await read(
			typing({ EDITOR: `sh -c 'printf "%s\\n" "$1" > "$1"' sh` }),
		);
		expect(path).toEndWith('/note.md');
		expect(existsSync(path)).toBe(false);
	});

	test('takes $VISUAL over $EDITOR, and vi when neither is set', async () => {
		const { note: read } = await parsed(note, []);
		expect(
			await read(
				typing({
					VISUAL: 'printf visual >',
					EDITOR: 'printf editor >',
				}),
			),
		).toBe('visual');
		const bin = join(dir, 'bin');
		const vi = join(bin, 'vi');
		mkdirSync(bin);
		writeFileSync(vi, '#!/bin/sh\nprintf vi > "$1"\n', { mode: 0o755 });
		expect(
			await read({
				stdin: terminal(),
				stdout: screen(),
				env: { PATH: `${bin}:${process.env.PATH}` },
			}),
		).toBe('vi');
	});

	test('refuses an editor that fails or saves nothing', async () => {
		const { note: read } = await parsed(note, []);
		expect(await refusedBy(read(typing({ EDITOR: 'exit 3;' })))).toBe(
			'exit 3; exited 3, so no --note was written',
		);
		expect(await refusedBy(read(typing({ EDITOR: 'true' })))).toBe(
			'--note is empty: true saved no text',
		);
	});

	test('holds SIGINT while the editor owns the terminal, and only then', async () => {
		const { note: read } = await parsed(note, []);
		const before = process.listenerCount('SIGINT');
		expect(
			await read(
				typing({ EDITOR: 'kill -INT $PPID; sleep 0.1; printf held >' }),
			),
		).toBe('held');
		expect(process.listenerCount('SIGINT')).toBe(before);
	});

	test('lets one text alone read stdin in a run', async () => {
		const parser = object({
			title: textOption('--title', NOTE),
			body: textOption('--body', NOTE),
		});
		const { title, body } = await parsed(parser, [
			'--title',
			'-',
			'--body',
			'-',
		]);
		const source = piped('one text');
		expect(await title(source)).toBe('one text');
		expect(await refusedBy(body(source))).toBe(
			'only one text may read stdin: --body - is the second',
		);
		const other = stdin({ tty: false, lines: ['again'] });
		expect(await body({ ...source, stdin: other })).toBe('again');
	});
});

describe('optionalTextOption', () => {
	const optional = object({ note: optionalTextOption('--note', NOTE) });

	test('is undefined when absent, on a terminal or off one', async () => {
		expect((await parsed(optional, [])).note).toBeUndefined();
	});

	test('reads a given text as textOption does', async () => {
		const inline = (await parsed(optional, ['--note', ' inline ']))
			.note;
		expect(await inline?.(piped())).toBe('inline');
		const fromStdin = (await parsed(optional, ['--note', '-'])).note;
		expect(await fromStdin?.(piped('piped'))).toBe('piped');
		expect(inline?.given).toBe(true);
	});
});
