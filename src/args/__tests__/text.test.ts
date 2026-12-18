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

import { config } from '../../core/__tests__/fixture.ts';
import type { Context } from '../../core/command.ts';
import { Refusal } from '../../core/errors.ts';
import { programs } from '../../core/__tests__/programs.ts';
import type { Environment } from '../../core/xdg.ts';
import {
	hermetic,
	runCaptured,
	usageError,
} from '../../testing/program.ts';
import {
	capture,
	screen,
	stdin,
	terminal,
} from '../../testing/streams.ts';
import type { StreamName } from '../../testing/streams.ts';
import {
	formatMessage,
	message,
	object,
	optionalTextOption,
	parse,
	textArgument,
	textOption,
} from '../index.ts';
import type { Parser, TextReader, TextSource } from '../index.ts';

const NOTE = { description: message`The note.` };

const OFF_TERMINAL =
	'--note is needed off a terminal: --note <text>, or --note - to read it from stdin';

// The reader alone: an absent text is judged when it is read.
const LATER = { ...NOTE, absent: 'when-read' } as const;

const dir = mkdtempSync(join(tmpdir(), 'cli-text-'));

const note = object({ note: textOption('--note', LATER) });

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

/**
 * `act`'s result with the process's stdin, stdout and stderr on a
 * terminal but for `off`; each stream's own `isTTY` is restored after.
 */
async function onProcessTerminal<T>(
	off: StreamName | undefined,
	act: () => Promise<T>,
): Promise<T> {
	const names = ['stdin', 'stdout', 'stderr'] as const;
	const held = names.map(
		name =>
			[
				name,
				Object.getOwnPropertyDescriptor(process[name], 'isTTY'),
			] as const,
	);
	for (const name of names)
		Object.defineProperty(process[name], 'isTTY', {
			value: name !== off,
			configurable: true,
		});
	try {
		return await act();
	} finally {
		for (const [name, descriptor] of held)
			if (descriptor)
				Object.defineProperty(process[name], 'isTTY', descriptor);
			else delete (process[name] as { isTTY?: boolean }).isTTY;
	}
}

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
			note: textOption('--note', { ...LATER, suffix: '.md' }),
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

describe('a text option, absent, in a run', () => {
	const { leaf, program } = programs(config).over();

	const printing = (
		name: string,
		read: Parser<'sync', TextReader, unknown>,
	) =>
		leaf({
			name,
			description: `Print ${name}.`,
			args: object({ read }),
			plan: ({ read }, ctx: Context) => ({
				readOnly: true,
				run: async () => {
					ctx.out(await read(ctx));
					return 0;
				},
			}),
		});

	const nt = program({
		name: 'nt',
		globals: { json: true },
		commands: [
			printing(
				'note',
				textOption('--text', { ...NOTE, absent: 'editor' }),
			),
			printing(
				'edge',
				textOption('--reason', { ...NOTE, absent: 'required' }),
			),
			printing(
				'later',
				textOption('--text', { ...NOTE, absent: 'when-read' }),
			),
			printing('plain', textOption('--text', NOTE)),
		],
		session: () => ({ context: base => base }),
	});

	const opts = {
		load: hermetic(config),
		env: { PATH: process.env.PATH, EDITOR: 'printf written >' },
	};

	const neededOffTerminal =
		'--text is needed off a terminal: --text <text>, or --text - to read it from stdin';

	test("'editor', off a terminal, refuses at the parse under the leaf's usage, exit 2", async () => {
		expect(await runCaptured(nt.run, ['note'], opts)).toEqual(
			await usageError(nt.run, ['note'], neededOffTerminal, opts),
		);
		for (const piped of [['stdin'], ['stdout'], ['stderr']] as const) {
			const { code, stderr } = await runCaptured(
				nt.run,
				['note'],
				opts,
				{
					tty: true,
					piped,
				},
			);
			expect(code).toBe(2);
			expect(stderr).toEndWith(`Error: ${neededOffTerminal}\n`);
		}
	});

	test("'editor', on a terminal, opens the editor when the text is read", async () => {
		expect(
			await runCaptured(nt.run, ['note'], opts, { tty: true }),
		).toEqual({ code: 0, stdout: 'written\n', stderr: '' });
	});

	test("'editor' reads a given text off a terminal as any text", async () => {
		expect(
			await runCaptured(nt.run, ['note', '--text', 'typed'], opts),
		).toEqual({ code: 0, stdout: 'typed\n', stderr: '' });
	});

	test("'editor' shows the editor as the flag's default in help", async () => {
		const { code, stdout } = await runCaptured(
			nt.run,
			['note', '--help'],
			opts,
		);
		expect(code).toBe(0);
		expect(stdout).toMatch(
			/--text TEXT +The note\. \[the editor, on a terminal\]/,
		);
	});

	test("'required' opens no editor: absent is Optique's missing option, on a terminal too", async () => {
		const missing = 'Missing option `--reason`.';
		expect(await runCaptured(nt.run, ['edge'], opts)).toEqual(
			await usageError(nt.run, ['edge'], missing, opts),
		);
		expect(
			(await runCaptured(nt.run, ['edge'], opts, { tty: true })).code,
		).toBe(2);
		const json = await runCaptured(nt.run, ['--json', 'edge'], opts);
		expect(json.code).toBe(2);
		expect(JSON.parse(json.stdout)).toEqual({ error: missing });
	});

	test("'when-read' parses absent off a terminal and refuses only once read", async () => {
		expect(await runCaptured(nt.run, ['later'], opts)).toEqual({
			code: 2,
			stdout: '',
			stderr: `error: ${neededOffTerminal}\n`,
		});
		expect(
			await runCaptured(nt.run, ['later'], opts, { tty: true }),
		).toEqual({ code: 0, stdout: 'written\n', stderr: '' });
	});

	test("'editor' is the default", async () => {
		expect(await runCaptured(nt.run, ['plain'], opts)).toEqual(
			await usageError(nt.run, ['plain'], neededOffTerminal, opts),
		);
		expect(
			await runCaptured(nt.run, ['plain'], opts, { tty: true }),
		).toEqual({ code: 0, stdout: 'written\n', stderr: '' });
	});

	test("'editor', parsed outside a run, judges the process's stdin, stdout and stderr", async () => {
		const editor = object({
			note: textOption('--note', { ...NOTE, absent: 'editor' }),
		});

		const judged = (off?: StreamName) =>
			onProcessTerminal(off, async () => {
				const result = await parse(editor, []);
				return result.success
					? result.value.note.given
					: formatMessage(result.error, { colors: false });
			});

		expect(await judged()).toBe(false);
		for (const off of ['stdin', 'stdout', 'stderr'] as const)
			expect(await judged(off)).toBe(OFF_TERMINAL);
	});
});

describe('textArgument', () => {
	const NOTE_ARGUMENT = {
		metavar: 'NOTE',
		description: message`The note.`,
	} as const;

	const one = object({
		note: textArgument({ ...NOTE_ARGUMENT, absent: 'when-read' }),
	});

	const rest = object({
		note: textArgument({
			...NOTE_ARGUMENT,
			absent: 'when-read',
			words: 'rest',
		}),
	});

	test('takes one word, trimmed, or - for stdin', async () => {
		const { note: inline } = await parsed(one, [' a note ']);
		expect(inline.given).toBe(true);
		expect(await inline(piped())).toBe('a note');
		const { note: fromStdin } = await parsed(one, ['-']);
		expect(await fromStdin(piped('from stdin'))).toBe('from stdin');
	});

	test('takes the rest of the words as one text, words after -- included, or - alone for stdin', async () => {
		const { note: words } = await parsed(rest, ['two', 'words']);
		expect(await words(piped())).toBe('two words');
		const { note: quoted } = await parsed(rest, ['--', '-x', 'y']);
		expect(await quoted(piped())).toBe('-x y');
		const { note: fromStdin } = await parsed(rest, ['-']);
		expect(await fromStdin(piped('piped'))).toBe('piped');
		const { note: dash } = await parsed(rest, ['-', 'and']);
		expect(await dash(piped('unread'))).toBe('- and');
	});

	test('absent, opens the editor on a file named for it once read, and refuses then off a terminal', async () => {
		for (const parser of [one, rest]) {
			const { note: read } = await parsed(parser, []);
			expect(read.given).toBe(false);
			expect(await refusedBy(read(piped()))).toBe(
				'NOTE is needed off a terminal: the text, or - to read it from stdin',
			);
		}
		const suffixed = object({
			note: textArgument({
				...NOTE_ARGUMENT,
				absent: 'when-read',
				suffix: '.md',
			}),
		});
		const { note: read } = await parsed(suffixed, []);
		const path = await read(
			typing({ EDITOR: `sh -c 'printf "%s\\n" "$1" > "$1"' sh` }),
		);
		expect(path).toEndWith('/note.md');
		expect(await refusedBy(read(typing({ EDITOR: 'true' })))).toBe(
			'NOTE is empty: true saved no text',
		);
	});

	test("'required' is Optique's missing argument, one word or the rest", async () => {
		for (const words of ['one', 'rest'] as const) {
			const result = await parse(
				object({
					note: textArgument({
						...NOTE_ARGUMENT,
						words,
						absent: 'required',
					}),
				}),
				[],
			);
			expect(
				result.success
					? 'parsed'
					: formatMessage(result.error, { colors: false }),
			).toBe('Missing required argument.');
		}
	});

	test('refuses an empty text, naming the argument', async () => {
		const { note: read } = await parsed(one, ['  ']);
		expect(await refusedBy(read(piped()))).toBe('NOTE is empty');
	});

	test('shares the one stdin guard with text options', async () => {
		const both = object({
			text: textOption('--text', NOTE),
			note: textArgument(NOTE_ARGUMENT),
		});
		const { text, note: read } = await parsed(both, [
			'--text',
			'-',
			'-',
		]);
		const source = piped('once');
		expect(await text(source)).toBe('once');
		expect(await refusedBy(read(source))).toBe(
			'only one text may read stdin: NOTE - is the second',
		);
	});
});

describe('textArgument in a run', () => {
	const { leaf, program } = programs(config).over();

	const nt = program({
		name: 'nt',
		commands: [
			leaf({
				name: 'note',
				description: 'Note.',
				args: object({
					text: textOption('--text', { ...NOTE, absent: 'when-read' }),
					note: textArgument({
						metavar: 'NOTE',
						description: message`The note.`,
						absent: 'editor',
						words: 'rest',
					}),
				}),
				plan: ({ text, note }, ctx: Context) => ({
					readOnly: true,
					run: async () => {
						if (text.given) ctx.out(await text(ctx));
						ctx.out(await note(ctx));
						return 0;
					},
				}),
			}),
			leaf({
				name: 'x',
				description: 'x',
				plan: () => ({ steps: [] }),
			}),
		],
		session: () => ({ context: base => base }),
	});

	const opts = {
		load: hermetic(config),
		env: { PATH: process.env.PATH },
	};

	test("'editor', off a terminal, refuses at the parse under the leaf's usage", async () => {
		expect(await runCaptured(nt.run, ['note'], opts)).toEqual(
			await usageError(
				nt.run,
				['note'],
				'NOTE is needed off a terminal: the text, or - to read it from stdin',
				opts,
			),
		);
	});

	test('shows the editor as its default in help', async () => {
		const { stdout } = await runCaptured(
			nt.run,
			['note', '--help'],
			opts,
		);
		expect(stdout).toMatch(
			/NOTE +The note\. \[the editor, on a terminal\]/,
		);
	});

	test('refuses a second reader of the run’s stdin, exit 2', async () => {
		expect(
			await runCaptured(nt.run, ['note', '--text', '-', '-'], {
				...opts,
				stdin: stdin({ tty: false, lines: ['piped'] }),
			}),
		).toEqual({
			code: 2,
			stdout: 'piped\n',
			stderr:
				'error: only one text may read stdin: NOTE - is the second\n',
		});
	});
});
