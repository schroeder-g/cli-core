import { describe, expect, test } from 'bun:test';

import { fixtureTree } from '../../testing/index.ts';
import { builders } from '../tree/builders.ts';
import type { Action, Context } from '../command.ts';
import { run } from './fixture.ts';

const { leaf } = builders<Context>();

const writing = (word: string) => (ctx: Context) => {
	ctx.stdout.write(`${word}\n`);
	return 0;
};

describe('an action', () => {
	test('describes itself unless it reads or answers its own dry run', () => {
		// @ts-expect-error: --dry-run would print a describe() it lacks
		const bare: Action = { run: writing('ran') };
		const reading: Action = { readOnly: true, run: writing('read') };
		const previewing: Action = { dryRun: 'self', run: writing('saw') };
		const describing: Action = {
			describe: () => ['would write'],
			run: writing('wrote'),
		};
		expect([bare, reading, previewing, describing]).toHaveLength(4);
	});

	test('with no describe runs under --dry-run when it reads or answers its own dry run', async () => {
		const program = fixtureTree(
			leaf({
				name: 'read',
				description: 'Reads.',
				plan: () => ({ readOnly: true, run: writing('read') }),
			}),
			leaf({
				name: 'preview',
				description: 'Previews.',
				plan: () => ({
					dryRun: 'self',
					run: ctx => writing(ctx.dryRun ? 'would' : 'did')(ctx),
				}),
			}),
		);
		expect(await run(['--dry-run', 'read'], { program })).toEqual({
			code: 0,
			stdout: 'read\n',
			stderr: '',
		});
		expect(await run(['--dry-run', 'preview'], { program })).toEqual({
			code: 0,
			stdout: 'would\n',
			stderr: '',
		});
	});
});
