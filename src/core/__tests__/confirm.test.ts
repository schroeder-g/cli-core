import { describe, expect, test } from 'bun:test';

import {
	capture,
	refused,
	screen,
	stdin,
	terminal,
	testContext,
} from '../../testing/index.ts';
import type { Context } from '../command.ts';
import { confirmed } from '../confirm.ts';

const QUESTION = {
	what: 'drop the table',
	word: 'drop',
	untouched: 'the table is untouched',
} as const;

describe('confirmed', () => {
	test("takes the run's --yes when the caller passes none", async () => {
		await expect(
			confirmed(testContext('/', { yes: true }), QUESTION),
		).resolves.toBeUndefined();
		await refused(
			confirmed(testContext('/', { yes: false }), QUESTION),
			'drop the table needs --yes',
		);
	});

	test("the caller's answer stands over the run's", async () => {
		await expect(
			confirmed(testContext('/', { yes: false }), {
				...QUESTION,
				yes: true,
			}),
		).resolves.toBeUndefined();
	});
});

describe('confirmed off a terminal', () => {
	const asking = (streams: Partial<Context>) =>
		testContext('/', {
			stdin: terminal(),
			stdout: screen(),
			stderr: screen(),
			prompt: () => Promise.resolve('drop'),
			...streams,
		});

	test('asks only when stdin, stdout and stderr are all terminals', async () => {
		await expect(
			confirmed(asking({}), QUESTION),
		).resolves.toBeUndefined();
		for (const off of [
			{ stdout: capture() },
			{ stderr: capture() },
			{ stdin: stdin({ tty: false }) },
		])
			await refused(
				confirmed(asking(off), QUESTION),
				'drop the table needs --yes off a terminal',
			);
	});
});
