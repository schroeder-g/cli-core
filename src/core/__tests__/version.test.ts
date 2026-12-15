import { describe, expect, test } from 'bun:test';

import { runCaptured, usageError } from '../../testing/index.ts';
import type { Context } from '../command.ts';
import { Refusal } from '../errors.ts';
import { commands } from '../program.ts';
import type { ProgramSpec, VersionReport } from '../program.ts';
import { config, nothing } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

const REPORT: VersionReport = {
	version: '1.2.3',
	commit: 'abc1234',
	dirty: true,
};

const { leaf, program } = commands(config).over<Context>();

const defined = (
	more: Partial<ProgramSpec<Context, FixtureConfig>> = {},
) =>
	program({
		name: 'pr',
		commands: [
			leaf({ name: 'task', description: 'Run it.', plan: nothing }),
		],
		session: () => {
			throw new Error('a session was built');
		},
		...more,
	});

const opts = {
	load: (): never => {
		throw new Error('a config was loaded');
	},
};

const run = (argv: readonly string[], of = defined()) =>
	runCaptured(of.run, argv, opts);

const lines = (...found: string[]) => `${found.join('\n')}\n`;

const versioned = defined({ version: () => REPORT });

describe('--version', () => {
	test('prints the declared version, then a line per further fact, with no session, context or config', async () => {
		const printed = {
			code: 0,
			stdout: lines('version: 1.2.3', 'commit: abc1234', 'dirty: true'),
			stderr: '',
		};
		expect(await run(['--version'], versioned)).toEqual(printed);
		expect(
			await run(
				['--config', 'none.toml', '-v', '--version'],
				versioned,
			),
		).toEqual(printed);
		const later = defined({
			version: () =>
				Promise.resolve({
					commit: 'abc1234',
					dirty: true,
					version: '1.2.3',
				}),
		});
		expect(await run(['--version'], later)).toEqual(printed);
	});

	test('prints the declared version as its object under --json, whether or not the program declares the flag', async () => {
		for (const of of [
			versioned,
			defined({ version: () => REPORT, globals: { json: true } }),
		]) {
			const { code, stdout, stderr } = await run(
				['--json', '--version'],
				of,
			);
			expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
			expect(stdout.endsWith('\n')).toBe(true);
			expect(JSON.parse(stdout)).toEqual(REPORT);
		}
	});

	test('prints the declared version of no program that declares none: refused by name, exit 2', async () => {
		expect(await run(['--version'])).toEqual({
			code: 2,
			stdout: '',
			stderr: lines('error: pr declares no version'),
		});
		const json = await run(
			['--version', '--json'],
			defined({ globals: { json: true } }),
		);
		expect(json.code).toBe(2);
		expect(JSON.parse(json.stdout)).toEqual({
			error: 'pr declares no version',
		});
	});

	test('prints the declared version only for a root option: past a command word or a -- the run is the ordinary one', async () => {
		const live = {
			version: () => REPORT,
			session: () => ({ context: (base: Context) => base }),
		};
		const of = defined(live);
		const hermetic = { load: () => config.load(undefined, {}) };
		expect(
			await runCaptured(of.run, ['task', '--version'], hermetic),
		).toEqual(
			await usageError(
				of.run,
				['task'],
				'Unexpected option or argument: "--version".',
				hermetic,
			),
		);
		const quoted = await runCaptured(
			of.run,
			['--', '--version'],
			hermetic,
		);
		expect(quoted.code).toBe(2);
		expect(quoted.stdout).toBe('');
	});

	test('prints the declared version unless what answers it refuses or fails, reported as any run', async () => {
		const refusing = defined({
			version: () => {
				throw new Refusal('no checkout', { try: ['pr help'] });
			},
		});
		expect(await run(['--version'], refusing)).toEqual({
			code: 2,
			stdout: '',
			stderr: lines('error: no checkout', 'Try: pr help'),
		});
		const failing = defined({
			version: () => Promise.reject(new Error('unreadable')),
		});
		const failed = await run(['--version'], failing);
		expect(failed.code).toBe(1);
		expect(failed.stderr).toContain('unreadable');
	});
});
