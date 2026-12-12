import { describe, expect, test } from 'bun:test';

import {
	capture,
	fixtureTree,
	screen,
	testContext,
} from '../../testing/index.ts';
import { builders } from '../builders.ts';
import type { Context } from '../command.ts';
import { run } from './fixture.ts';

const { leaf } = builders<Context>();

const telling = fixtureTree(
	leaf({
		name: 'tell',
		description: 'Writes a line to each stream and its colours.',
		plan: () => ({
			readOnly: true,
			run: ctx => {
				ctx.out(`out ${ctx.colour.out}`);
				ctx.err(`err ${ctx.colour.err}`);
				return 0;
			},
		}),
	}),
);

describe("a context's line writers", () => {
	test('write one line to stdout and one to stderr', async () => {
		expect(await run(['tell'], { program: telling })).toEqual({
			code: 0,
			stdout: 'out false\n',
			stderr: 'err false\n',
		});
	});

	test('colour a stream on a terminal unless NO_COLOR names a value', async () => {
		const stdout = screen();
		const { stderr } = await run(['tell'], {
			program: telling,
			stdout,
			env: {},
		});
		expect(stdout.text()).toBe('out true\n');
		expect(stderr).toBe('err false\n');
		const painted = screen();
		await run(['tell'], {
			program: telling,
			stdout: painted,
			env: { NO_COLOR: '' },
		});
		expect(painted.text()).toBe('out true\n');
		const plain = screen();
		await run(['tell'], {
			program: telling,
			stdout: plain,
			env: { NO_COLOR: '1' },
		});
		expect(plain.text()).toBe('out false\n');
	});

	test("are a test context's too, over the streams and env it is given", () => {
		const stdout = capture();
		const stderr = screen();
		const ctx = testContext('/', { stdout, stderr });
		ctx.out('to out');
		ctx.err('to err');
		expect(stdout.text()).toBe('to out\n');
		expect(stderr.text()).toBe('to err\n');
		expect(ctx.colour).toEqual({ out: false, err: true });
		expect(
			testContext('/', { stderr: screen(), env: { NO_COLOR: '1' } })
				.colour.err,
		).toBe(false);
	});
});
