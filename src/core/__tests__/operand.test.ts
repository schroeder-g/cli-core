import { describe, expect, test } from 'bun:test';

import { operandProgram, runOf } from './operands.ts';

const MODES = ['sync', 'async'] as const;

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
		expect(stderr).toStartWith('Usage: fx spec status');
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

	test('prints its operand before its verbs, after the flags', async () => {
		const { code, stdout } = await run(['spec', '--help']);
		expect(code).toBe(0);
		expect(stdout.split('\n')[0]).toMatch(
			/^Usage: fx spec \[--dry-run\] .*\[SPEC\] COMMAND \[ARG\.\.\.\]$/,
		);
		expect(stdout).toMatch(/^ {2}SPEC {2,}The spec\.$/m);
	});
});
