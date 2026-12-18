import { beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROGRAM = join(import.meta.dir, '..', 'nt.ts');

let home: string;

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), 'nt-'));
});

/** The README's program run as its shebang runs it, in `home`. */
const nt = (
	argv: readonly string[],
	env: Record<string, string> = {},
) => {
	const run = Bun.spawnSync(
		['bun', '--env-file=/dev/null', PROGRAM, ...argv],
		{
			cwd: home,
			env: { PATH: process.env.PATH, XDG_CONFIG_HOME: home, ...env },
		},
	);
	return { code: run.exitCode, stdout: run.stdout.toString() };
};

describe("the README's program", () => {
	test('--help lists its group', () => {
		const help = nt(['--help']);
		expect(help.code).toBe(0);
		expect(help.stdout).toMatch(/notes\s+Keep notes\./);
	});

	test('--version prints the version it declares', () => {
		expect(nt(['--version'])).toEqual({
			code: 0,
			stdout: 'version: 1.0.0\n',
		});
	});

	test("a leaf's help page states what it writes", () => {
		const help = nt(['notes', 'add', '--help']);
		expect(help.code).toBe(0);
		expect(help.stdout).toContain('Writes: notes (appends)\n');
	});

	test('adds a note and lists it', () => {
		expect(nt(['notes', 'add', 'buy milk']).code).toBe(0);
		expect(nt(['notes', 'list'])).toEqual({
			code: 0,
			stdout: 'buy milk\n',
		});
	});

	test('`+` adds a note, as its words rewrite it', () => {
		expect(nt(['+', 'buy milk']).code).toBe(0);
		expect(nt(['notes', 'list'])).toEqual({
			code: 0,
			stdout: 'buy milk\n',
		});
	});

	test('`+` past a global is rewritten too', () => {
		const planned = nt(['--dry-run', '+', 'buy milk']);
		expect(planned.code).toBe(0);
		expect(planned.stdout).toContain('# Append the note');
		expect(existsSync(join(home, 'notes.txt'))).toBe(false);
	});

	test('`+` past a `--config` value is rewritten too', () => {
		const config = join(home, 'nt.toml');
		writeFileSync(config, 'file = "other.txt"\n');
		expect(nt(['--config', config, '+', 'buy milk']).code).toBe(0);
		expect(nt(['--config', config, 'notes', 'list'])).toEqual({
			code: 0,
			stdout: 'buy milk\n',
		});
	});

	test('a `+` a `--` quotes is left as it is', () => {
		const quoted = nt(['--dry-run', '--', '+', 'buy milk']);
		expect(quoted.code).toBe(2);
		expect(quoted.stdout).not.toContain('# Append the note');
	});

	test('a dry run prints the step and adds nothing', () => {
		const planned = nt(['--dry-run', 'notes', 'add', 'buy milk']);
		expect(planned.code).toBe(0);
		expect(planned.stdout).toContain('# Append the note');
		expect(existsSync(join(home, 'notes.txt'))).toBe(false);
	});

	test('NT_FILE names the file', () => {
		const other = join(home, 'other.txt');
		writeFileSync(other, 'from elsewhere\n');
		expect(nt(['notes', 'list'], { NT_FILE: other }).stdout).toBe(
			'from elsewhere\n',
		);
	});
});
