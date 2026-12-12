import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { runSpawned, scratchDirs } from '../index.ts';

const scratch = scratchDirs();

afterEach(() => {
	scratch.clean();
});

describe('runSpawned', () => {
	test('captures the code and streams of a program run in cwd, under env, fed stdin', async () => {
		const dir = scratch.make();
		expect(
			await runSpawned(
				[
					'sh',
					'-c',
					'pwd; echo "$GREETING"; cat; echo oops >&2; exit 3',
				],
				{
					cwd: dir,
					env: { PATH: process.env.PATH ?? '', GREETING: 'hello' },
					stdin: 'typed\n',
				},
			),
		).toEqual({
			code: 3,
			stdout: `${dir}\nhello\ntyped\n`,
			stderr: 'oops\n',
		});
	});

	test('answers once every process the run started has ended, one it left running apart from its streams included', async () => {
		const left = (file: string) =>
			`(sleep 0.3; echo late > ${file}) </dev/null >/dev/null 2>&1 &`;

		const dir = scratch.make();
		const run = await runSpawned(
			[
				'sh',
				'-c',
				`${left('child')} sh -c '${left('grandchild')}'; echo started`,
			],
			{ cwd: dir },
		);
		expect(run).toEqual({ code: 0, stdout: 'started\n', stderr: '' });
		expect([
			readFileSync(join(dir, 'child'), 'utf8'),
			readFileSync(join(dir, 'grandchild'), 'utf8'),
		]).toEqual(['late\n', 'late\n']);
	});

	test('waits out a process the run left running though a collection runs while it waits', async () => {
		const dir = scratch.make();
		const collected = setInterval(() => Bun.gc(true), 20);
		const run = await runSpawned(
			[
				'sh',
				'-c',
				'(sleep 0.3; echo late > left) </dev/null >/dev/null 2>&1 &',
			],
			{ cwd: dir },
		);
		clearInterval(collected);
		expect(run.code).toBe(0);
		expect(readFileSync(join(dir, 'left'), 'utf8')).toBe('late\n');
	});

	test('answers 128 and the number of the signal that ended the run', async () => {
		expect((await runSpawned(['sh', '-c', 'kill -TERM $$'])).code).toBe(
			143,
		);
	});

	test('rejects a program that cannot start', async () => {
		await expect(
			runSpawned(['cli-core-no-such-program']),
		).rejects.toThrow('cli-core-no-such-program');
	});
});
