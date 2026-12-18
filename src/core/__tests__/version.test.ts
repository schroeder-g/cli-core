import { describe, expect, test } from 'bun:test';

import { flag, merge, object, or } from '../../args/index.ts';
import {
	assertAgentReady,
	hermetic,
	runCaptured,
	usageError,
} from '../../testing/index.ts';
import type { Context } from '../command.ts';
import { declareWhole, describeProgram } from '../help/describe.ts';
import type { FieldDescription } from '../help/describe.ts';
import { Refusal } from '../errors.ts';
import { programs } from './programs.ts';
import type { ProgramSpec, VersionReport } from '../program.ts';
import { config, nothing, session } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

const REPORT: VersionReport = {
	version: '1.2.3',
	commit: 'abc1234',
	dirty: true,
};

const { leaf, program } = programs(config).over<Context>();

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

	test('prints the declared version as its object under a declared --json, read as the root option --version is', async () => {
		const of = defined({
			version: () => REPORT,
			globals: { json: true },
		});
		const { code, stdout, stderr } = await run(
			['--json', '--version'],
			of,
		);
		expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
		expect(stdout.endsWith('\n')).toBe(true);
		expect(JSON.parse(stdout)).toEqual(REPORT);
		const text = lines(
			'version: 1.2.3',
			'commit: abc1234',
			'dirty: true',
		);
		expect(
			(await run(['--version', 'task', '--json'], of)).stdout,
		).toBe(text);
		expect((await run(['--json', '--version'], versioned)).stdout).toBe(
			text,
		);
	});

	test('prints the declared version first and each further fact on one line, a fact left undefined on none', async () => {
		const of = defined({
			version: () => ({
				7: 'seven',
				note: 'two\nlines',
				version: '1.2.3',
				...({ launcher: undefined } as object),
			}),
		});
		expect((await run(['--version'], of)).stdout).toBe(
			lines('version: 1.2.3', '7: seven', 'note: two\\x0alines'),
		);
	});

	test('prints the declared version ahead of help, an option it does not know and any later word', async () => {
		const printed = await run(['--version'], versioned);
		for (const argv of [
			['--help', '--version'],
			['--version', '-h'],
			['--version', '--bogus'],
			['--version', 'task'],
			['--version', '--', 'task'],
		])
			expect(await run(argv, versioned)).toEqual(printed);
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
		expect((await run(['--version', '--json'])).stdout).toBe('');
	});

	test('prints the declared version of no program that declares none, pointing to its version command where it has one', async () => {
		const of = defined({
			commands: [
				leaf({
					name: 'version',
					description: 'Print it.',
					plan: nothing,
				}),
			],
		});
		expect((await run(['--version'], of)).stderr).toBe(
			lines('error: pr declares no version', 'Try: pr version'),
		);
	});

	test('prints the declared version only for a root option: past a command word or a -- the run is the ordinary one', async () => {
		const of = defined({ version: () => REPORT, session });
		const loading = { load: hermetic(config) };
		expect(
			await runCaptured(of.run, ['task', '--version'], loading),
		).toEqual(
			await usageError(
				of.run,
				['task'],
				'Unexpected option or argument: "--version".',
				loading,
			),
		);
		const quoted = await runCaptured(
			of.run,
			['--', '--version'],
			loading,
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
		const unversioned = defined({
			version: () => ({ commit: 'abc1234' }) as never,
		});
		expect(await run(['--version'], unversioned)).toMatchObject({
			code: 1,
			stdout: '',
		});
	});
});

describe('a declared version', () => {
	const VERSION_FLAG: FieldDescription = {
		kind: 'flag',
		names: ['--version'],
		description: 'Print the version.',
		required: false,
	};

	const listing = defined({ version: () => REPORT, session });

	const loads = { load: hermetic(config) };

	const ran = (argv: readonly string[], of: typeof listing) =>
		runCaptured(of.run, argv, loads);

	const mistyped = 'Unexpected option or argument: "--verison".';

	const lists = (page: string) =>
		page
			.split('\n')
			.some(line => /^\s+--version\s+Print the version\.$/.test(line));

	test('lists --version on the root page, in the described globals and for an unknown root flag near it, and nowhere where none is declared; assertAgentReady reads the globals', async () => {
		expect(lists((await ran(['--help'], listing)).stdout)).toBe(true);
		expect(lists((await ran(['help'], listing)).stdout)).toBe(true);
		expect(lists((await ran(['task', '--help'], listing)).stdout)).toBe(
			false,
		);
		const { globals } = await describeProgram(listing);
		expect(globals).toContainEqual(VERSION_FLAG);
		// The document lists the globals in the page's order, `--version`
		// ahead of help, whose text is the page's own.
		const page = (await ran(['--help'], listing)).stdout.split('\n');

		const lineOf = (field: FieldDescription) =>
			page.findIndex(
				line =>
					field.kind === 'flag'
					&& line.trimStart().startsWith(field.names.join(', ')),
			);

		const at = globals.map(lineOf);
		expect(at).not.toContain(-1);
		expect(at).toEqual(at.toSorted((a, b) => a - b));
		expect(globals.slice(-2)).toEqual([
			VERSION_FLAG,
			expect.objectContaining({ names: ['-h', '--help'] }),
		]);
		expect(page[at.at(-1) ?? -1]).toEndWith(
			globals.at(-1)?.description ?? 'none',
		);
		expect(
			JSON.parse((await ran(['help', '--json'], listing)).stdout)
				.globals,
		).toContainEqual(VERSION_FLAG);
		expect(await ran(['--verison'], listing)).toEqual(
			await usageError(listing.run, [], mistyped, loads, [
				'Try: pr --version',
			]),
		);
		// A value typed beside the mistyped option is never spelled.
		for (const [argv, spelt] of [
			[['--verison', 'PLACEHOLDER-VALUE'], 'pr --version <VALUE>'],
			[['--verison=PLACEHOLDER-VALUE'], 'pr --version=<VALUE>'],
			[
				['--verison', 'PLACEHOLDER-VALUE', 'task'],
				'pr --version <VALUE> task',
			],
		] as const)
			expect((await ran(argv, listing)).stderr.split('\n').at(-2)).toBe(
				`Try: ${spelt}`,
			);
		await assertAgentReady(listing);

		const bare = defined({ session });
		expect((await ran(['--help'], bare)).stdout).not.toContain(
			'--version',
		);
		expect((await describeProgram(bare)).globals).not.toContainEqual(
			VERSION_FLAG,
		);
		expect(await ran(['--verison'], bare)).toEqual(
			await usageError(bare.run, [], mistyped, loads),
		);

		const task = leaf({
			name: 'task',
			description: 'Run it.',
			plan: nothing,
		});
		const other = leaf({
			name: 'other',
			description: 'Run the other.',
			plan: nothing,
		});
		const undescribed = {};
		declareWhole(undescribed, () =>
			Promise.resolve({
				name: 'pr',
				core: [],
				exits: [],
				variables: [],
				program: merge(
					or(task, other) as never,
					object({ raw: flag('--raw') }),
				),
				commands: [task, other] as never,
			}),
		);
		await expect(
			assertAgentReady(undescribed as never),
		).rejects.toThrow(
			'pr is not described for an agent:\n  pr: --raw has no description',
		);
	});
});
