import { describe, expect, test } from 'bun:test';

import { commandAt, isBuilt, membersOf, nameOf } from '../../index.ts';
import type { Context } from '../../index.ts';
import { builders } from '../builders.ts';

const { leaf, group, notBuilt } = builders<Context>();

const nothing = () => ({ steps: [] });

const start = leaf({
	name: 'start',
	description: 'Start.',
	plan: nothing,
});

const stop = leaf({
	name: 'stop',
	description: 'Stop.',
	plan: notBuilt,
});

const shout = leaf({
	name: 'shout',
	description: 'Shout.',
	plan: notBuilt,
});

const roar = leaf({
	name: 'roar',
	description: 'Roar.',
	plan: notBuilt,
});

const loud = group({
	name: 'loud',
	description: 'Loudly.',
	commands: [shout, roar],
});

const dev = group({
	name: 'dev',
	description: 'Run it here.',
	commands: [start, stop, loud],
});

const commands = [dev, start];

describe("a group's members", () => {
	test('are the commands it was built over, in order; a leaf has none', () => {
		expect(membersOf(dev)?.map(nameOf)).toEqual([
			'start',
			'stop',
			'loud',
		]);
		expect(membersOf(start)).toBeUndefined();
	});

	test("are walked by path among a program's commands, at any depth", () => {
		expect(commandAt(commands, ['dev'])).toBe(dev);
		expect(commandAt(commands, ['dev', 'loud', 'roar'])).toBe(roar);
		expect(commandAt(commands, ['start'])).toBe(start);
		expect(commandAt(commands, [])).toBeUndefined();
		expect(commandAt(commands, ['dev', 'nope'])).toBeUndefined();
		expect(commandAt(commands, ['start', 'more'])).toBeUndefined();
	});
});

describe('whether a command is built', () => {
	test('a leaf is unless notBuilt plans it, from whichever builders it came', () => {
		const other = builders<Context>();
		expect(isBuilt(start)).toBe(true);
		expect(isBuilt(stop)).toBe(false);
		expect(
			isBuilt(
				other.leaf({
					name: 'later',
					description: 'Later.',
					plan: notBuilt,
				}),
			),
		).toBe(false);
	});

	test('a group is when any command under it is', () => {
		expect(isBuilt(loud)).toBe(false);
		expect(isBuilt(dev)).toBe(true);
	});
});
