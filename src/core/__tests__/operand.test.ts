import { describe, expect, test } from 'bun:test';

import { candidates } from '../../testing/index.ts';
import { operandProgram, parsed, runOf } from './operands.ts';

const MODES = ['sync', 'async'] as const;

const FLAGS =
	'[--dry-run] [--config FILE] [(-q/--quiet | [-v/--verbose...])]';

/** What the verb's run saw, as it printed it. */
const seenBy = (stdout: string): unknown => JSON.parse(stdout);

describe.each(MODES)('an operand group over a %s value', mode => {
	const run = runOf(operandProgram(mode));

	const shows = async (argv: readonly string[]) => {
		const { code, stdout, stderr } = await run(argv);
		expect({ argv, code, stderr }).toEqual({
			argv,
			code: 0,
			stderr: '',
		});
		return seenBy(stdout);
	};

	const refuses = async (argv: readonly string[], word: string) => {
		const { code, stdout, stderr } = await run(argv);
		expect({ argv, code, stdout }).toEqual({
			argv,
			code: 2,
			stdout: '',
		});
		expect(stderr).toContain(
			`Error: Unexpected option or argument: "${word}".`,
		);
		return stderr;
	};

	test('reads its operand before a verb, which plans and runs over the context its over gives', async () => {
		expect(await shows(['spec', 'alpha', 'show'])).toEqual({
			spec: { word: 'alpha', value: 'alpha' },
		});
	});

	test('leaves the operand out where a verb comes first: the verb wins over the operand', async () => {
		expect(await shows(['spec', 'show'])).toEqual({ spec: {} });
		expect(await shows(['spec', 'show', 'alpha'])).toEqual({
			spec: {},
			id: 'alpha',
		});
	});

	test('takes no word after its verb, nor a second operand', async () => {
		const stderr = await refuses(['spec', 'status', 'alpha'], 'alpha');
		expect(stderr).toStartWith(
			`Usage: fx spec [SPEC] status ${FLAGS}\n`,
		);
		await refuses(['spec', 'alpha', 'beta', 'show'], 'beta');
		await refuses(['spec', 'alpha', 'task', 'claim', 'T02'], 'T02');
	});

	test('quotes the one word after a --, the options after it read as options', async () => {
		expect(await shows(['spec', '--', 'show', 'show'])).toEqual({
			spec: { word: 'show', value: 'show' },
		});
		expect(
			await shows([
				'spec',
				'--',
				'--weird',
				'task',
				'T02',
				'claim',
				'--owner',
				'al',
			]),
		).toEqual({
			spec: { word: '--weird', value: '--weird' },
			task: { word: 'T02', value: '--weird:T02' },
			owner: 'al',
		});
		expect(await shows(['spec', 'alpha', 'show', '--', '--x'])).toEqual(
			{
				spec: { word: 'alpha', value: 'alpha' },
				id: '--x',
			},
		);
	});

	test('takes the globals between its operand and its verb', async () => {
		for (const argv of [
			['spec', '--dry-run', 'alpha', 'show'],
			['spec', 'alpha', '--dry-run', 'show'],
		])
			expect(await shows(argv)).toEqual({
				spec: { word: 'alpha', value: 'alpha' },
			});
	});

	test('nests, the inner operand derived from the outer one, or from its default where none is typed', async () => {
		expect(
			await shows([
				'spec',
				'beta',
				'task',
				'T02',
				'claim',
				'--owner',
				'al',
			]),
		).toEqual({
			spec: { word: 'beta', value: 'beta' },
			task: { word: 'T02', value: 'beta:T02' },
			owner: 'al',
		});
		expect(await shows(['spec', 'task', '2', 'log'])).toEqual({
			spec: {},
			task: { word: '2', value: 'default:2' },
		});
		expect(
			await shows(['spec', 'alpha', 'task', '--', 'claim', 'log']),
		).toEqual({
			spec: { word: 'alpha', value: 'alpha' },
			task: { word: 'claim', value: 'alpha:claim' },
		});
	});

	test('opens no screen of a group past it', async () => {
		for (const argv of [
			['spec', 'notes'],
			['spec', 'alpha', 'notes'],
		]) {
			const { code, stdout } = await run(argv, {}, { tty: true });
			expect({ argv, code, stdout }).toEqual({
				argv,
				code: 2,
				stdout: '',
			});
		}
	});

	/** The page every argv prints, which must be one, opening on `usage`. */
	const pageOf = async (
		argvs: readonly (readonly string[])[],
		usage: string,
	) => {
		const pages = new Set<string>();
		for (const argv of argvs) {
			const { code, stdout, stderr } = await run(argv);
			expect({ argv, code, stderr }).toEqual({
				argv,
				code: 0,
				stderr: '',
			});
			pages.add(stdout);
		}
		expect(pages.size).toBe(1);
		const [page = ''] = pages;
		expect(page.split('\n')[0]).toBe(`Usage: ${usage}`);
		return page;
	};

	test('prints its operand before its verbs, after the flags', async () => {
		const page = await pageOf(
			[
				['spec', '--help'],
				['spec', '-h'],
				['help', 'spec'],
				['spec', 'alpha', '-h'],
				['help', 'spec', 'alpha'],
			],
			`fx spec ${FLAGS} [SPEC] COMMAND [ARG...]`,
		);
		expect(page).toMatch(/^ {2}SPEC {2,}The spec\.$/m);
	});

	test("keeps each operand an ancestor reads after the ancestor's name, on a help page and above a usage error", async () => {
		await pageOf(
			[
				['spec', 'task', '--help'],
				['spec', 'alpha', 'task', '-h'],
				['spec', '--', 'show', 'task', '-h'],
				['help', 'spec', 'alpha', 'task'],
				['help', 'spec', 'task'],
			],
			`fx spec [SPEC] task ${FLAGS} [TASK] COMMAND [ARG...]`,
		);
		await pageOf(
			[
				['spec', 'alpha', 'task', 'T02', 'claim', '-h'],
				['help', 'spec', 'task', 'claim'],
			],
			`fx spec [SPEC] task [TASK] claim --owner OWNER ${FLAGS}`,
		);
		const { code, stderr } = await run([
			'spec',
			'alpha',
			'task',
			'T02',
			'claim',
		]);
		expect({ code, stderr }).toEqual({
			code: 2,
			stderr: `Usage: fx spec [SPEC] task [TASK] claim --owner OWNER ${FLAGS}\nError: Missing option \`--owner\`.\n`,
		});
	});

	test('lists a group past it, and its usage, on stderr when named alone', async () => {
		const { code, stdout, stderr } = await run([
			'spec',
			'alpha',
			'notes',
		]);
		expect({ code, stdout }).toEqual({ code: 2, stdout: '' });
		expect(stderr.split('\n')[0]).toBe(
			`Usage: fx spec [SPEC] notes ${FLAGS} COMMAND [ARG...]`,
		);
		expect(stderr).toContain('  add ');
	});

	test('refuses help at a word past it that names nothing, under its usage', async () => {
		for (const argv of [
			['help', 'spec', 'alpha', 'frob'],
			['spec', 'alpha', 'frob', '-h'],
		])
			expect({ argv, ...(await run(argv)) }).toEqual({
				argv,
				code: 2,
				stdout: '',
				stderr: `Usage: fx spec ${FLAGS} [SPEC] COMMAND [ARG...]\nError: Unexpected option or subcommand: \`frob\`.\n`,
			});
	});

	test('reads no operand under help', async () => {
		parsed.length = 0;
		for (const argv of [
			['spec', 'alpha', '-h'],
			['help', 'spec', 'beta', 'task', 'T02', 'claim'],
			['spec', '--', 'gamma', 'task', 'T09', '--help'],
			['help', 'spec', 'alpha', 'frob'],
		])
			await run(argv);
		expect(parsed).toEqual([]);
		await run(['spec', 'alpha', 'show']);
		expect(parsed).toContain('alpha');
	});

	/** What a TAB after `words` offers, the meta flags left out. */
	const offers = async (...words: readonly string[]) => {
		const { code, stdout } = await run(['completion', 'zsh', ...words]);
		expect(code).toBe(0);
		return candidates(stdout)
			.map(({ name }) => name)
			.filter(name => name !== '-h' && name !== '--help');
	};

	test('completes its verbs and its operands at it, its verbs past an operand, and its operands alone past a --', async () => {
		const verbs = ['show', 'status', 'task', 'notes'];
		expect(await offers('spec', '')).toEqual([
			...verbs,
			'alpha',
			'beta',
		]);
		expect(await offers('spec', '--dry-run', '')).toEqual([
			...verbs,
			'alpha',
			'beta',
		]);
		expect(await offers('spec', '--', '')).toEqual(['alpha', 'beta']);
		expect(await offers('spec', 'alpha', '')).toEqual(verbs);
		expect(await offers('spec', 'alpha', '--dry-run', '')).toEqual(
			verbs,
		);
		expect(await offers('spec', 'status', '')).toEqual([
			'--dry-run',
			'--config',
			'--quiet',
			'--verbose',
		]);
	});

	test("completes a nested group's operands from the operand typed before it", async () => {
		expect(await offers('spec', 'alpha', 'task', '')).toEqual([
			'claim',
			'log',
			'alpha-T01',
		]);
		expect(await offers('spec', '--', 'beta', 'task', '')).toEqual([
			'claim',
			'log',
			'beta-T01',
		]);
		expect(await offers('spec', 'alpha', 'task', '--', '')).toEqual([
			'alpha-T01',
		]);
		expect(await offers('spec', 'alpha', 'task', 'T02', '')).toEqual([
			'claim',
			'log',
		]);
	});
});

describe('an operand group over an async source', () => {
	const run = runOf(operandProgram('async'));

	test("completes its operands in the request's surroundings, the run's variables among them", async () => {
		const env = { FX_SPEC: 'gamma' };
		for (const [words, offered] of [
			[['spec', ''], 'gamma'],
			[['spec', 'gamma', 'task', ''], 'gamma-T01'],
		] as const) {
			const { stdout } = await run(['completion', 'zsh', ...words], {
				env,
			});
			expect(candidates(stdout).map(({ name }) => name)).toContain(
				offered,
			);
		}
	});
});
