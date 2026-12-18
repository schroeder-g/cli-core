import { describe, expect, test } from 'bun:test';

import { Failure } from '../../core/errors.ts';
import { stubTools } from '../../testing/index.ts';
import { freePort } from '../../testing/ports.ts';
import { portHolder, until, waitForPort } from '../ports.ts';

const PORT = 4321;

/** Well under the 5 s the stalled lsof runs for. */
const TIMEOUT_BOUND_MS = 3000;

const stubs = stubTools({ lsof: 'exit 1' });

describe('until', () => {
	test('answers false for a wait called off before it began', async () => {
		let checks = 0;
		const off = AbortSignal.abort();
		expect(
			await until(
				() => {
					checks++;
					return false;
				},
				1_000,
				off,
			),
		).toBe(false);
		expect(checks).toBe(0);
	});

	test('answers false for a wait called off while it polls', async () => {
		const off = new AbortController();
		setTimeout(() => off.abort(), 150);
		expect(await until(() => false, 10_000, off.signal)).toBe(false);
	});

	test('waitForPort answers false for a wait already called off', async () => {
		expect(
			await waitForPort(await freePort(), 1_000, AbortSignal.abort()),
		).toBe(false);
	});
});

describe('portHolder', () => {
	test('answers the first listener lsof names, and nothing where none listens', async () => {
		stubs.stub(
			'lsof',
			String.raw`printf 'p42\ncnode\nf7\np43\ncbun\n'`,
		);
		expect(await portHolder(PORT)).toEqual({
			pid: 42,
			command: 'node',
		});
		expect(stubs.calls('lsof')).toEqual([
			`-nP -iTCP:${PORT} -sTCP:LISTEN -Fpc`,
		]);
		stubs.stub('lsof', 'exit 1');
		expect(await portHolder(PORT)).toBeUndefined();
	});

	test('answers an empty command where lsof names none', async () => {
		stubs.stub('lsof', String.raw`printf 'p42\n'`);
		expect(await portHolder(PORT)).toEqual({ pid: 42, command: '' });
	});

	test('fails once lsof runs past timeoutMs', async () => {
		stubs.stub('lsof', 'exec /bin/sleep 5');
		const started = performance.now();
		const held = portHolder(PORT, { timeoutMs: 200 });
		await expect(held).rejects.toThrow(Failure);
		await expect(held).rejects.toThrow(
			`cannot tell whether port ${PORT} is busy: lsof timed out after 0.2 s`,
		);
		expect(performance.now() - started).toBeLessThan(TIMEOUT_BOUND_MS);
	});

	test('fails where lsof is not on PATH', async () => {
		stubs.only();
		stubs.unstub('lsof');
		await expect(portHolder(PORT, { timeoutMs: 200 })).rejects.toThrow(
			`cannot tell whether port ${PORT} is busy`,
		);
	});
});
