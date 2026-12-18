import { describe, expect, test } from 'bun:test';

import { invocationOf } from '../../core/resolve.ts';
import { capture, testContext } from '../../testing/index.ts';
import { spawnChild } from '../spawn.ts';

describe('spawnChild', () => {
	test('kill on a detached child whose group has gone does nothing, as on one that is not detached', async () => {
		for (const detached of [false, true]) {
			const child = await spawnChild(
				{ title: 'quits', cwd: '.', argv: ['true'] },
				{ detached, output: { prefix: 'quits' } },
			);
			expect(await child.exited).toBe(0);
			expect(() => child.kill('SIGTERM')).not.toThrow();
		}
	});

	test("writes a run's due completed line ahead of the child's output", async () => {
		const stdout = capture();
		const ctx = testContext('.', {
			stdout,
			stderr: stdout,
			invocation: invocationOf(
				'demo',
				['serve'],
				words => stdout.write(`→ demo ${words.join(' ')}\n`),
				true,
			),
		});
		const child = await spawnChild(
			{ title: 'echo', cwd: '.', argv: ['echo', 'serving'] },
			{ streams: ctx },
		);
		expect(await child.exited).toBe(0);
		expect(stdout.text()).toBe('→ demo serve\nserving\n');
	});
});
