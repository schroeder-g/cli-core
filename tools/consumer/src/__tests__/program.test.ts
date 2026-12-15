import { expect, test } from 'bun:test';

import { describeProgram } from '@four7/cli-core';
import {
	assertAgentReady,
	runCaptured,
	usageError,
} from '@four7/cli-core/testing';

import { nt } from '../program.ts';

const run = (argv: readonly string[]) => runCaptured(nt.run, argv, {});

/**
 * `usageError`'s answer at the root, then the lines a refused word
 * gains.
 */
const refusedWord = async (
	word: string,
	...lines: readonly string[]
) => {
	const refusal = await usageError(
		nt.run,
		[],
		`Unexpected option or argument: "${word}".`,
		{},
	);
	return {
		...refusal,
		stderr: `${refusal.stderr}${lines.map(line => `${line}\n`).join('')}`,
	};
};

test('a dry run prints the plan', async () => {
	const planned = await run(['--dry-run', 'notes', 'add', 'hi']);
	expect(planned.code).toBe(0);
	expect(planned.stdout).toContain('Append the note');
});

test('--version prints the declared version', async () => {
	expect(await run(['--version'])).toMatchObject({
		code: 0,
		stdout: 'version: 1.0.0\n',
	});
	expect(await run(['--json', '--version'])).toMatchObject({
		code: 0,
		stdout: 'version: 1.0.0\n',
	});
});

test('help --json prints the tree describeProgram answers', async () => {
	const help = await run(['help', '--json']);
	expect(help.code).toBe(0);
	const description = await describeProgram(nt);
	expect(JSON.parse(help.stdout)).toEqual(description);
	expect(description).toMatchObject({ version: 1, name: 'nt' });
	expect(
		description.variables.find(({ name }) => name === 'NT_FILE'),
	).toEqual({
		name: 'NT_FILE',
		description: 'The file the notes are kept in.',
	});
	expect(
		description.leaves.map(({ spelling, effects }) => [
			spelling,
			effects,
		]),
	).toEqual([
		[
			'nt notes add',
			{ writes: [{ record: 'notes', mode: 'appends' }] },
		],
		['nt notes list', { reads: ['notes'] }],
		[
			'nt sync push',
			{
				reads: ['notes'],
				writes: [{ record: 'remote', mode: 'replaces' }],
			},
		],
		[
			'nt sync pull',
			{
				reads: ['remote'],
				writes: [{ record: 'notes', mode: 'replaces' }],
			},
		],
		['nt i', {}],
		['nt completion', {}],
	]);
});

test("a leaf's help page states what it reads and writes", async () => {
	const help = await run(['sync', 'push', '--help']);
	expect(help.code).toBe(0);
	expect(help.stdout).toContain(
		'Reads: notes\nWrites: remote (replaces)\n',
	);
});

test('help finds a command by a record it reads or writes', async () => {
	expect(await run(['help', 'remote'])).toMatchObject({
		code: 0,
		stdout: 'nt sync push  Push them.\nnt sync pull  Pull them.\n',
	});
});

test('a refused word names the full spelling to try', async () => {
	expect(await run(['--dry-run', 'push'])).toEqual(
		await refusedWord('push', 'Try: nt --dry-run sync push'),
	);
});

test('a refused word near no command points to the search', async () => {
	expect(await run(['zebra'])).toEqual(
		await refusedWord('zebra', 'Find a command: nt help <word>'),
	);
});

test('the program is described for an agent', async () => {
	await assertAgentReady(nt);
});
