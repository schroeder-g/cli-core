import { describe, expect, test } from 'bun:test';

import { hermetic, runCaptured } from '../../testing/index.ts';
import { membersOf } from '../tree/landing.ts';
import { programs } from './programs.ts';
import { config } from './fixture.ts';

const { leaf, group, program } = programs(config).over();

const only = leaf({
	name: 'only',
	description: 'The one.',
	plan: () => ({
		readOnly: true,
		run: ctx => {
			ctx.stdout.write('ran only\n');
			return 0;
		},
	}),
});

const lone = group({
	name: 'lone',
	description: 'A group of one.',
	commands: [only],
});

const held = program({
	name: 'gr',
	commands: [
		lone,
		leaf({
			name: 'other',
			description: 'Other.',
			plan: () => ({ steps: [] }),
		}),
	],
	session: () => ({ context: base => base }),
});

const run = (argv: readonly string[]) =>
	runCaptured(held.run, argv, { load: hermetic(config) });

describe('a group of one command', () => {
	test('holds it, runs it and lists it on its help page', async () => {
		expect(membersOf(lone)).toEqual([only]);
		expect(await run(['lone', 'only'])).toEqual({
			code: 0,
			stdout: 'ran only\n',
			stderr: '',
		});
		const help = await run(['lone', '--help']);
		expect(help.code).toBe(0);
		expect(help.stdout).toContain('Usage: gr lone');
		expect(help.stdout).toMatch(/^\s+only\s+The one\.$/m);
	});

	test('refuses a word that names nothing in it, under its usage', async () => {
		const refused = await run(['lone', 'other']);
		expect(refused.code).toBe(2);
		expect(refused.stderr).toContain('Usage: gr lone');
	});

	test('holds one route, which stands in until it is named', () => {
		const stand = group({
			name: 'lazy',
			description: 'Lazy.',
			commands: [{ name: 'up', description: 'Up.', load: () => only }],
		});
		expect(membersOf(stand)).toHaveLength(1);
	});
});

describe('a group of no command', () => {
	test('is refused as it is built, by its name', () => {
		expect(() =>
			group({ name: 'empty', description: 'Empty.', commands: [] }),
		).toThrow('empty holds no command');
		expect(() =>
			program({
				name: 'gr',
				commands: [
					{
						name: 'void',
						description: 'Void.',
						group: { whole: () => lone, members: [] },
					},
				],
				session: () => ({ context: base => base }),
			}),
		).toThrow('void holds no command');
	});
});
