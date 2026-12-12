import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';

import { Refusal } from '../errors.ts';
import { stdinOnce, stdinText } from '../stdin.ts';

const STDIN = join(import.meta.dir, '..', 'stdin.ts');

const dir = mkdtempSync(join(tmpdir(), 'cli-stdin-'));

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe('stdinText', () => {
	test('reads a stream to its end, a character split across chunks whole', async () => {
		const stream = new PassThrough();
		const accent = Buffer.from('é');
		stream.write('a note, ');
		stream.write(accent.subarray(0, 1));
		stream.write(accent.subarray(1));
		stream.end('\nand a line\n');
		expect(await stdinText(stream)).toBe('a note, é\nand a line\n');
	});

	test('reads the process’s stdin over a regular file once it has been made', async () => {
		const input = join(dir, 'input.txt');
		writeFileSync(input, 'from a file\n');
		const script = join(dir, 'late.ts');
		writeFileSync(
			script,
			`import { stdinText } from ${JSON.stringify(STDIN)};
const stdin = process.stdin;
await Bun.sleep(20);
process.stdout.write(await stdinText(stdin));
`,
		);
		const proc = Bun.spawn(
			[
				'sh',
				'-c',
				'exec "$1" "$2" < "$3"',
				'sh',
				process.execPath,
				script,
				input,
			],
			{ stdout: 'pipe', stderr: 'inherit' },
		);
		expect(await proc.exited).toBe(0);
		expect(await new Response(proc.stdout).text()).toBe(
			'from a file\n',
		);
	});
});

describe('stdinOnce', () => {
	const ended = (text: string) => {
		const stream = new PassThrough();
		stream.end(text);
		return stream;
	};

	test('reads a stream once, and refuses a second reader naming it', async () => {
		const stream = ended('the text\n');
		expect(await stdinOnce(stream, '--title -')).toBe('the text\n');
		const second = stdinOnce(stream, '--body -');
		await expect(second).rejects.toBeInstanceOf(Refusal);
		await expect(second).rejects.toThrow(
			'only one text may read stdin: --body - is the second',
		);
		expect(await stdinOnce(ended('another'), '--body -')).toBe(
			'another',
		);
	});

	test('refuses a second reader of the process’s stdin read over a regular file', async () => {
		const input = join(dir, 'once.txt');
		writeFileSync(input, 'from a file\n');
		const script = join(dir, 'twice.ts');
		writeFileSync(
			script,
			`import { stdinOnce } from ${JSON.stringify(STDIN)};
process.stdout.write(await stdinOnce(process.stdin, 'first'));
await stdinOnce(process.stdin, 'NOTE -').catch(error => process.stdout.write(error.message));
`,
		);
		const proc = Bun.spawn(
			[
				'sh',
				'-c',
				'exec "$1" "$2" < "$3"',
				'sh',
				process.execPath,
				script,
				input,
			],
			{ stdout: 'pipe', stderr: 'inherit' },
		);
		expect(await proc.exited).toBe(0);
		expect(await new Response(proc.stdout).text()).toBe(
			'from a file\nonly one text may read stdin: NOTE - is the second',
		);
	});
});
