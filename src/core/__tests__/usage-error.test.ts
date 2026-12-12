import { describe, expect, test } from 'bun:test';

import { argument, object, string } from '../../args/index.ts';
import {
	hermetic,
	runCaptured,
	usageError,
} from '../../testing/index.ts';
import { UsageError } from '../errors.ts';
import { commands } from '../program.ts';
import { config } from './fixture.ts';

const REASON = 'name the databases to drop, or pass --orphans';

const { leaf, group, program } = commands(config).over();

const dropping = program({
	name: 'ue',
	globals: { json: true },
	refusal: (_report, write) => write('a refusal in the program style'),
	commands: [
		group({
			name: 'db',
			description: 'The databases.',
			commands: [
				leaf({
					name: 'drop',
					description: 'Drop databases.',
					args: object({ name: argument(string({ metavar: 'NAME' })) }),
					plan: () => {
						throw new UsageError(REASON);
					},
				}),
				leaf({
					name: 'list',
					description: 'List databases.',
					plan: () => ({
						readOnly: true,
						run: () => {
							throw new UsageError('no such list', {
								detail: ['try db drop'],
							});
						},
					}),
				}),
			],
		}),
	],
	session: () => ({ context: base => base }),
});

const opts = { load: hermetic(config) };

const run = (argv: readonly string[]) =>
	runCaptured(dropping.run, argv, opts);

describe('a usage error', () => {
	test("prints the leaf's usage, then Error: and its reason, as a parse error does, and exits 2", async () => {
		expect(await run(['db', 'drop', 'x'])).toEqual(
			await usageError(dropping.run, ['db', 'drop'], REASON, opts),
		);
		expect(await run(['db', 'drop', 'x'])).toEqual({
			code: 2,
			stdout: '',
			stderr: expect.stringMatching(
				new RegExp(
					`^Usage: ue db drop [^\\n]*NAME[^\\n]*\\nError: ${REASON}\\n$`,
				),
			),
		});
	});

	test('writes its detail indented under the error', async () => {
		const { code, stderr } = await run(['db', 'list']);
		expect(code).toBe(2);
		expect(stderr).toEndWith('\nError: no such list\n  try db drop\n');
	});

	test('under --json, also answers its reason as JSON on stdout', async () => {
		const plain = await run(['db', 'drop', 'x']);
		const json = await run(['--json', 'db', 'drop', 'x']);
		expect(json.code).toBe(2);
		expect(json.stderr).toBe(plain.stderr);
		expect(JSON.parse(json.stdout)).toEqual({ error: REASON });
		expect(
			JSON.parse((await run(['--json', 'db', 'list'])).stdout),
		).toEqual({
			error: 'no such list',
			detail: ['try db drop'],
		});
	});
});
