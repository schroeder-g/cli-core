import { describe, expect, test } from 'bun:test';

import { holdPort } from '../index.ts';

const RELEASE_WITHIN_MS = 1_000;

describe('holdPort', () => {
	test('releases a port a fetch was aborted on', async () => {
		const held = await holdPort();
		await fetch(`http://127.0.0.1:${held.port}/`, {
			signal: AbortSignal.timeout(150),
		}).catch(() => undefined);
		const released = await Promise.race([
			held.release().then(() => true),
			Bun.sleep(RELEASE_WITHIN_MS).then(() => false),
		]);
		expect(released).toBe(true);
	});
});
