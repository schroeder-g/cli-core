import { describe, expect, test } from 'bun:test';

import { refused, testContext } from '../../testing/index.ts';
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
