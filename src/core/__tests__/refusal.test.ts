import { describe, expect, test } from 'bun:test';

import { hermetic, runCaptured } from '../../testing/index.ts';
import { Refusal } from '../errors.ts';
import { commands } from '../program.ts';
import type { ProgramSpec } from '../program.ts';
import type { Context } from '../command.ts';
import { config } from './fixture.ts';
import type { FixtureConfig } from './fixture.ts';

const { leaf, program } = commands(config).over();

const refusing = (refusal: Refusal) => () => {
	throw refusal;
};

const commandsOf = [
	leaf({
		name: 'deny',
		description: 'Refuse with a reason and its detail.',
		plan: refusing(
			new Refusal('the gate is shut', {
				detail: ['the key is lost', 'the guard\u001b[31m is out'],
				code: 3,
			}),
		),
	}),
	leaf({
		name: 'shrug',
		description: 'Refuse plainly.',
		plan: refusing(new Refusal('nothing to do')),
	}),
];

const refuser = (
	spec: Partial<ProgramSpec<Context, FixtureConfig>> = {},
) =>
	program({
		name: 'rf',
		globals: { json: true },
		commands: commandsOf,
		session: () => ({ context: base => base }),
		...spec,
	});

const run = (argv: readonly string[], defined = refuser()) =>
	runCaptured(defined.run, argv, { load: hermetic(config) });

describe('a refusal', () => {
	test('prints its reason, then its detail indented, and exits with its code', async () => {
		expect(await run(['deny'])).toEqual({
			code: 3,
			stdout: '',
			stderr:
				'error: the gate is shut\n  the key is lost\n  the guard\\x1b[31m is out\n',
		});
		expect(await run(['shrug'])).toEqual({
			code: 2,
			stdout: '',
			stderr: 'error: nothing to do\n',
		});
	});

	test('under --json, also answers one JSON document on stdout', async () => {
		const denied = await run(['--json', 'deny']);
		expect(denied.code).toBe(3);
		expect(denied.stderr).toBe((await run(['deny'])).stderr);
		expect(JSON.parse(denied.stdout)).toEqual({
			error: 'the gate is shut',
			detail: ['the key is lost', 'the guard\u001b[31m is out'],
		});
		expect(denied.stdout.trimEnd().split('\n')).toHaveLength(1);
		const shrugged = await run(['shrug', '--json']);
		expect(JSON.parse(shrugged.stdout)).toEqual({
			error: 'nothing to do',
		});
	});

	test('under --json, a parse error answers its text as JSON, stderr as without', async () => {
		for (const argv of [['nope'], ['deny', '--nope']]) {
			const plain = await run(argv);
			const json = await run(['--json', ...argv]);
			expect(json.code).toBe(2);
			expect(json.stderr).toBe(plain.stderr);
			expect(JSON.parse(json.stdout)).toEqual({
				error: expect.stringMatching(
					/^Unexpected option or argument: /,
				),
			});
		}
		expect((await run(['nope'])).stdout).toBe('');
	});

	test("is restyled on stderr by the program's renderer, its JSON cli-core's", async () => {
		const styled = refuser({
			refusal: ({ message, detail, code }, write) => {
				write(`refused (${code}): ${message}`);
				for (const line of detail) write(`  - ${line}`);
			},
		});
		const denied = await run(['--json', 'deny'], styled);
		expect(denied.code).toBe(3);
		expect(denied.stderr).toBe(
			'refused (3): the gate is shut\n  - the key is lost\n  - the guard\u001b[31m is out\n',
		);
		expect(JSON.parse(denied.stdout)).toEqual({
			error: 'the gate is shut',
			detail: ['the key is lost', 'the guard\u001b[31m is out'],
		});
	});

	test('answers no JSON where the program declares no --json', async () => {
		const plain = refuser({ globals: {} });
		expect((await run(['deny'], plain)).stdout).toBe('');
		expect((await run(['--json', 'deny'], plain)).stdout).toBe('');
	});
});
