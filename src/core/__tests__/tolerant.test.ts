import {
	afterEach,
	beforeEach,
	describe,
	expect,
	test,
} from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runCaptured } from '../../testing/index.ts';
import type { Context } from '../command.ts';
import type { Environment } from '../config.ts';
import { Refusal } from '../errors.ts';
import { commands } from '../program.ts';
import { config } from './fixture.ts';

interface Ported extends Context {
	readonly port: number | undefined;
}

const { leaf, program } = commands(config).over<Ported>();

/** A leaf that writes what its run went on with, and past. */
const reporting = (name: string, tolerant?: true) =>
	leaf({
		name,
		description: `Report as ${name}.`,
		tolerant,
		plan: () => ({
			describe: () => [],
			run: ctx => {
				ctx.stdout.write(
					`${JSON.stringify({ root: ctx.root, port: ctx.port, tolerated: ctx.tolerated })}\n`,
				);
				return 0;
			},
		}),
	});

const programOver = (root?: (cwd: string) => string) =>
	program({
		name: 'tl',
		root,
		commands: [reporting('doctor', true), reporting('status')],
		session: run => ({
			context: base => ({ ...base, port: run.config().port }),
		}),
	});

let dir = '';

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'cli-tolerant-'));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

const report = async (
	defined: ReturnType<typeof programOver>,
	argv: readonly string[],
	env: Environment = {},
) => {
	const ran = await runCaptured(defined.run, argv, {
		cwd: dir,
		env: { HOME: join(dir, 'home'), ...env },
	});
	return {
		...ran,
		seen: ran.code === 0 ? JSON.parse(ran.stdout) : undefined,
	};
};

describe('a tolerant leaf', () => {
	const outside = programOver(() => {
		throw new Refusal('not inside a checkout');
	});

	test('runs past a root that cannot be found, over the working directory', async () => {
		expect((await report(outside, ['doctor'])).seen).toEqual({
			root: dir,
			tolerated: { root: 'not inside a checkout' },
		});
		const refused = await report(outside, ['status']);
		expect(refused.code).toBe(2);
		expect(refused.stderr).toBe('error: not inside a checkout\n');
	});

	test('runs past a config file that fails, over the variables, or the defaults where they fail too', async () => {
		const bad = join(dir, 'bad.toml');
		writeFileSync(bad, 'greeting = 3\n');
		const missing = join(dir, 'none.toml');
		const located = programOver();
		const overVariables = await report(
			located,
			['--config', bad, 'doctor'],
			{ FIXTURE_PORT: '4700' },
		);
		expect(overVariables.seen).toEqual({
			root: dir,
			port: 4700,
			tolerated: {
				config: {
					message: expect.stringContaining(`invalid config in ${bad}`),
					readInstead: 'variables',
				},
			},
		});
		const overDefaults = await report(located, ['doctor'], {
			FIXTURE_CONFIG: missing,
			FIXTURE_PORT: 'next',
		});
		expect(overDefaults.seen).toEqual({
			root: dir,
			tolerated: {
				config: {
					message: `config file not found: ${missing}`,
					readInstead: 'defaults',
				},
			},
		});
		for (const argv of [['--config', bad, 'status']]) {
			const refused = await report(located, argv);
			expect(refused.code).toBe(2);
			expect(refused.stderr).toContain(`invalid config in ${bad}`);
		}
	});

	test('reads nothing tolerated where nothing refused, and a leaf not tolerant reads none', async () => {
		const located = programOver();
		expect((await report(located, ['doctor'])).seen).toEqual({
			root: dir,
			tolerated: {},
		});
		expect((await report(located, ['status'])).seen).toEqual({
			root: dir,
		});
	});
});
