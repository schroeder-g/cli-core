import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { cli } from '../../core/cli.ts';
import type { Context } from '../../core/command.ts';
import { defineConfig, verbatim } from '../../core/config.ts';
import {
	capture,
	kitContext,
	screen,
	testContext,
	writeUnder,
} from '../index.ts';

const VARIABLE = 'KIT_CONTEXT_FIXTURE_GREETING';

const config = defineConfig({
	name: 'kit-context-fixture',
	envPrefix: 'KIT_CONTEXT_FIXTURE_',
	schema: z
		.strictObject({ greeting: z.string().default('hello') })
		.prefault({}),
	variables: { GREETING: { path: ['greeting'], read: verbatim } },
});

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

/** A kit whose context carries its config, its state and its run's. */
const kitOver = (states: { built: number }) =>
	cli({
		config,
		state: run => {
			states.built++;
			return { mark: run.env.MARK };
		},
		session: ({ config: loaded, run }) => {
			const said = new Set<string>();
			return {
				context: base => ({
					...base,
					greeting: loaded().greeting,
					mark: run.state.mark,
					again: run.state.mark,
					cwd: run.cwd,
					colour: run.colour,
					said,
				}),
			};
		},
	});

describe('kitContext', () => {
	const saved = {
		home: process.env.HOME,
		variable: process.env[VARIABLE],
	};
	const dirs: string[] = [];

	const restore = (key: string, value: string | undefined): void => {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	};

	afterEach(() => {
		restore('HOME', saved.home);
		restore(VARIABLE, saved.variable);
		for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
	});

	test("is the kit's own session's context over a test context, as a leaf gets it", () => {
		const states = { built: 0 };
		const stdout = screen();
		const ctx = kitContext(kitOver(states), '/r', {
			env: { MARK: 'marked' },
			words: ['show'],
			program: 'prog',
			stdout,
		});
		const typed: Context & { readonly greeting: string } = ctx;
		expect(typed).toMatchObject({
			root: '/r',
			cwd: '/r',
			env: { MARK: 'marked' },
			greeting: 'hello',
			mark: 'marked',
			again: 'marked',
			colour: { out: true, err: false },
			stdout,
		});
		expect(ctx.said).toBeInstanceOf(Set);
		expect(ctx.invocation).toMatchObject({
			program: 'prog',
			words: ['show'],
		});
		expect(states.built).toBe(1);
	});

	test('loads the config over the env it is given alone, never the home or the variables of the process', () => {
		const home = mkdtempSync(join(tmpdir(), 'cli-core-kit-context-'));
		dirs.push(home);
		writeUnder(
			home,
			'.config/kit-context-fixture/config.toml',
			'greeting = "from home"\n',
		);
		process.env.HOME = home;
		process.env[VARIABLE] = 'from the process';
		const kit = kitOver({ built: 0 });

		expect(kitContext(kit, '/r').greeting).toBe('hello');
		expect(
			kitContext(kit, '/r', { env: { [VARIABLE]: 'from env' } })
				.greeting,
		).toBe('from env');
		expect(
			kitContext(kit, '/r', { env: { HOME: home } }).greeting,
		).toBe('from home');
	});
});
