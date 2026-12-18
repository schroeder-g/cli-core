import { describe, expect, test } from 'bun:test';

import { capture, testContext } from '../index.ts';

describe('testContext', () => {
	test('holds the words of the program it is given, none by default', () => {
		const ctx = testContext('/r', {
			program: 'prog',
			words: ['show', 'it'],
		});
		expect(ctx.invocation).toMatchObject({
			program: 'prog',
			words: ['show', 'it'],
			leafAt: 2,
			operands: [],
		});
		expect(ctx).not.toHaveProperty('words');
		expect(ctx).not.toHaveProperty('program');
		expect(testContext('/r').invocation).toMatchObject({
			program: '',
			words: [],
		});
	});

	test("writes the completed line a splice makes due to stderr, once, ahead of the next line, as a run's does", () => {
		const stdout = capture();
		const stderr = capture();
		const ctx = testContext('/r', {
			program: 'prog',
			words: ['show'],
			stdout,
			stderr,
		});
		ctx.invocation.splice(1, ['a b'], true);
		expect(stderr.text()).toBe('');
		ctx.out('shown');
		ctx.err('said');
		expect(stdout.text()).toBe('shown\n');
		expect(stderr.text()).toBe("→ prog show 'a b'\nsaid\n");
	});

	test('writes no line for a splice that completes nothing', () => {
		const stderr = capture();
		const ctx = testContext('/r', { words: ['show'], stderr });
		ctx.invocation.splice(1, ['--', '-b'], false);
		ctx.invocation.flush();
		expect(ctx.invocation.words).toEqual(['show', '--', '-b']);
		expect(stderr.text()).toBe('');
	});
});
