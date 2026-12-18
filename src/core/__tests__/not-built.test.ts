import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { string } from '@optique/core/valueparser';

import { routesOf, writeRoutes } from '../../routes/index.ts';
import {
	leafOf,
	treeIn,
	unbuiltLeafOf,
} from '../../routes/__tests__/trees.ts';
import {
	assertRoutes,
	hermetic,
	runCaptured,
	scratchDirs,
	writeUnder,
} from '../../testing/index.ts';
import { isBuilt, NOT_BUILT_MARK, standIn } from '../tree/builders.ts';
import type { Context, Member } from '../command.ts';
import { programs } from './programs.ts';
import { config } from './fixture.ts';

/** Each loader a route called, by its command's words. */
const LOADED: string[] = [];

const { leaf, group, operandGroup, notBuilt, program } =
	programs(config).over();

const nothing = () => ({ steps: [] });

const built = (name: string) =>
	leaf({ name, description: `Does ${name}.`, plan: nothing });

const unbuilt = (name: string) =>
	leaf({ name, description: `Does ${name}.`, plan: notBuilt });

const mixed = group({
	name: 'mixed',
	description: 'Some of it runs.',
	commands: [
		built('start'),
		unbuilt('stop'),
		group({
			name: 'later',
			description: 'None of it runs.',
			commands: [unbuilt('soon'), unbuilt('sooner')],
		}),
		group({
			name: 'partly',
			description: 'One of it runs.',
			commands: [unbuilt('never'), built('now')],
		}),
		operandGroup({
			name: 'each',
			description: 'None of it runs on one.',
			operand: { metavar: 'ONE', value: string({ metavar: 'ONE' }) },
			commands: [unbuilt('show')],
			over: ctx => ctx,
		}),
	],
});

const routes: Member<Context> = {
	name: 'routed',
	description: 'Loaded when named.',
	group: {
		whole: () => {
			LOADED.push('routed');
			return group({
				name: 'routed',
				description: 'Loaded when named.',
				commands: [built('ready'), unbuilt('pending')],
			});
		},
		members: [
			{
				name: 'ready',
				description: 'Does ready.',
				load: () => {
					LOADED.push('routed ready');
					return built('ready');
				},
			},
			{
				name: 'pending',
				description: 'Does pending.',
				unbuilt: true,
				load: () => {
					LOADED.push('routed pending');
					return unbuilt('pending');
				},
			},
		],
	},
};

const waiting: Member<Context> = {
	name: 'waiting',
	description: 'Loaded when named, and only refuses.',
	group: {
		whole: () => {
			LOADED.push('waiting');
			return group({
				name: 'waiting',
				description: 'Loaded when named, and only refuses.',
				commands: [unbuilt('one')],
			});
		},
		members: [{ name: 'one', description: 'Does one.', unbuilt: true }],
	},
};

const scoped: Member<Context> = {
	name: 'scoped',
	description: 'Loaded when named, over one.',
	group: {
		operand: { metavar: 'ONE' },
		whole: () => {
			LOADED.push('scoped');
			return operandGroup({
				name: 'scoped',
				description: 'Loaded when named, over one.',
				operand: { metavar: 'ONE', value: string({ metavar: 'ONE' }) },
				commands: [unbuilt('show')],
				over: ctx => ctx,
			});
		},
		members: [
			{ name: 'show', description: 'Does show.', unbuilt: true },
		],
	},
};

const marked = program({
	name: 'nb',
	commands: [
		mixed,
		routes,
		waiting,
		scoped,
		built('status'),
		unbuilt('report'),
		group({
			name: 'empty',
			description: 'Nothing here runs.',
			commands: [unbuilt('first')],
		}),
	],
	session: () => ({ context: base => base }),
});

/** The help page `argv` prints, and what printing it loaded. */
const page = async (argv: readonly string[]) => {
	LOADED.length = 0;
	const { code, stdout } = await runCaptured(marked.run, argv, {
		load: hermetic(config),
	});
	expect(code).toBe(0);
	return { stdout, loaded: [...LOADED] };
};

/** What the line of `stdout` that lists `name` says after it. */
const listed = (stdout: string, name: string): string =>
	stdout
		.split('\n')
		.map(line => line.trim().split(/\s{2,}/))
		.find(([first]) => first === name)
		?.slice(1)
		.join('  ') ?? '';

describe('a help listing', () => {
	test("says not built after an unbuilt leaf on its group's page, and nothing after a built one", async () => {
		const { stdout } = await page(['mixed', '--help']);
		expect(listed(stdout, 'stop')).toBe('Does stop. (not built)');
		expect(listed(stdout, 'start')).toBe('Does start.');
	});

	test("says not built after a top-level unbuilt leaf on the root's page", async () => {
		const { stdout } = await page(['--help']);
		expect(listed(stdout, 'report')).toBe('Does report. (not built)');
		expect(listed(stdout, 'status')).toBe('Does status.');
	});

	test('says not built after a group none of whose leaves is built, and nothing after one with a single built leaf', async () => {
		const root = await page(['--help']);
		expect(listed(root.stdout, 'empty')).toBe(
			'Nothing here runs. (not built)',
		);
		expect(listed(root.stdout, 'mixed')).toBe('Some of it runs.');
		const { stdout } = await page(['mixed', '--help']);
		expect(listed(stdout, 'later')).toBe(
			'None of it runs. (not built)',
		);
		expect(listed(stdout, 'each')).toBe(
			'None of it runs on one. (not built)',
		);
		expect(listed(stdout, 'partly')).toBe('One of it runs.');
	});

	test("says not built once on an unbuilt leaf's own page", async () => {
		const { stdout } = await page(['mixed', 'stop', '--help']);
		expect(stdout.match(/\(not built\)/g)).toEqual(['(not built)']);
		expect(stdout).toContain('Does stop. (not built)');
	});
});

describe('a completion candidate', () => {
	test('says not built after the description of an unbuilt command, and nothing after a built one', async () => {
		const { stdout } = await page(['completion', 'zsh', 'mixed', '']);
		expect(stdout).toContain('stop\0Does stop. (not built)\0\n');
		expect(stdout).toContain('later\0None of it runs. (not built)\0\n');
		expect(stdout).toContain('start\0Does start.\0\n');
	});
});

describe('unbuilt leaves behind a route', () => {
	const TREE = {
		'index.ts': [
			`import { ready } from './ready.ts';`,
			`import { pending } from './pending.ts';`,
			`import { later } from './later.ts';`,
			`export const COMMANDS = [ready, pending, later];`,
		].join('\n'),
		'ready.ts': `export const ready = ${leafOf('ready', 'Does ready.')};`,
		'pending.ts': `export const pending = ${unbuiltLeafOf('pending', 'Does pending.')};`,
		'later.ts': `export const later = group({ name: 'later', description: 'Later.', commands: [${unbuiltLeafOf('soon', 'Soon.')}] });`,
	};

	const scratch = scratchDirs();

	const tree = treeIn(scratch);

	afterEach(() => {
		scratch.clean();
	});

	test("are marked on their group's page from the route alone, its loader never called", async () => {
		const { stdout, loaded } = await page(['routed', '--help']);
		expect(listed(stdout, 'pending')).toBe(
			`Does pending.${NOT_BUILT_MARK}`,
		);
		expect(listed(stdout, 'ready')).toBe('Does ready.');
		expect(loaded).toEqual([]);
	});

	test('mark a route group none of whose leaves is built, on the page listing it, with nothing loaded', async () => {
		const { stdout, loaded } = await page(['--help']);
		expect(listed(stdout, 'waiting')).toBe(
			`Loaded when named, and only refuses.${NOT_BUILT_MARK}`,
		);
		expect(listed(stdout, 'scoped')).toBe(
			`Loaded when named, over one.${NOT_BUILT_MARK}`,
		);
		expect(listed(stdout, 'routed')).toBe('Loaded when named.');
		expect(loaded).toEqual([]);
	});

	test('are known to isBuilt from the stand-in of their route, before it loads', () => {
		const load = () => {
			throw new Error('loaded');
		};

		expect(
			isBuilt(
				standIn({ name: 'x', description: 'X.', unbuilt: true, load }),
			),
		).toBe(false);
		expect(
			isBuilt(standIn({ name: 'x', description: 'X.', load })),
		).toBe(true);
	});

	test('are marked the same once the route has loaded', async () => {
		const { stdout, loaded } = await page([
			'routed',
			'pending',
			'--help',
		]);
		expect(stdout.match(/\(not built\)/g)).toEqual(['(not built)']);
		expect(loaded).toEqual(['routed pending']);
	});

	test('are written by routesOf as unbuilt: true on their route alone, the description as it was declared', async () => {
		const root = tree(TREE);
		const { text } = await routesOf({ entry: join(root, 'index.ts') });
		expect(text.split('\n').slice(2, -1)).toEqual([
			'export const ROUTES = [',
			'\t{',
			'\t\tname: "ready",',
			'\t\tdescription: "Does ready.",',
			'\t\tload: () => import("./ready.ts").then(module => module.ready),',
			'\t},',
			'\t{',
			'\t\tname: "pending",',
			'\t\tdescription: "Does pending.",',
			'\t\tunbuilt: true,',
			'\t\tload: () => import("./pending.ts").then(module => module.pending),',
			'\t},',
			'\t{',
			'\t\tname: "later",',
			'\t\tdescription: "Later.",',
			'\t\tgroup: {',
			'\t\t\twhole: () => import("./later.ts").then(module => module.later),',
			'\t\t\tmembers: [',
			'\t\t\t\t{',
			'\t\t\t\t\tname: "soon",',
			'\t\t\t\t\tdescription: "Soon.",',
			'\t\t\t\t\tunbuilt: true,',
			'\t\t\t\t},',
			'\t\t\t],',
			'\t\t},',
			'\t},',
			'] as const;',
		]);
	});

	test('fail assertRoutes and a check on a routes.gen.ts that lacks their record', async () => {
		const root = tree(TREE);
		const entry = join(root, 'index.ts');
		const { routes } = await writeRoutes({ entry });
		await assertRoutes(entry);
		writeUnder(
			root,
			'routes.gen.ts',
			routes.text.replace('\t\tunbuilt: true,\n', ''),
		);
		await expect(assertRoutes(entry)).rejects.toThrow(
			'+ \t\tunbuilt: true,',
		);
		expect((await writeRoutes({ entry, check: true })).outcome).toBe(
			'stale',
		);
	});
});
