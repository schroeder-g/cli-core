import { describe, expect, test } from 'bun:test';

import { string } from '@optique/core/valueparser';

import {
	commandAt,
	isBuilt,
	landing,
	membersOf,
	nameOf,
} from '../../index.ts';
import type { Context, Screen } from '../../index.ts';
import { builders, screenAt } from '../tree/builders.ts';

const { leaf, group, operandGroup, notBuilt } = builders<Context>();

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

const claim = leaf({
	name: 'claim',
	description: 'Claim.',
	plan: notBuilt,
});

const shelf: Screen<Context> = () => 0;

const notes = group({
	name: 'notes',
	description: 'Notes.',
	commands: [claim],
	screen: shelf,
});

const task = operandGroup({
	name: 'task',
	description: 'One task.',
	operand: { metavar: 'TASK', value: string({ metavar: 'TASK' }) },
	commands: [claim],
	over: ctx => ctx,
});

const show = leaf({
	name: 'show',
	description: 'Show.',
	plan: notBuilt,
});

const spec = operandGroup({
	name: 'spec',
	description: 'One spec.',
	operand: { metavar: 'SPEC', value: string({ metavar: 'SPEC' }) },
	commands: [show, task, notes],
	over: ctx => ctx,
});

const commands = [dev, start, spec];

describe("a group's members", () => {
	test('are the commands it was built over, in order; a leaf has none', () => {
		expect(membersOf(dev)?.map(nameOf)).toEqual([
			'start',
			'stop',
			'loud',
		]);
		expect(membersOf(start)).toBeUndefined();
		expect(membersOf(spec)?.map(nameOf)).toEqual([
			'show',
			'task',
			'notes',
		]);
	});

	test("are walked by path among a program's commands, at any depth", () => {
		expect(commandAt(commands, ['dev'])).toBe(dev);
		expect(commandAt(commands, ['dev', 'loud', 'roar'])).toBe(roar);
		expect(commandAt(commands, ['start'])).toBe(start);
		expect(commandAt(commands, [])).toBeUndefined();
		expect(commandAt(commands, ['dev', 'nope'])).toBeUndefined();
		expect(commandAt(commands, ['start', 'more'])).toBeUndefined();
	});

	test("are walked through an operand group's operands", () => {
		expect(commandAt(commands, ['spec', 'alpha', 'show'])).toBe(show);
		expect(commandAt(commands, ['spec', 'show'])).toBe(show);
		expect(commandAt(commands, ['spec', 'alpha'])).toBe(spec);
		expect(
			commandAt(commands, ['spec', 'alpha', 'task', 'T02', 'claim']),
		).toBe(claim);
		expect(commandAt(commands, ['spec', '--', 'show', 'task'])).toBe(
			task,
		);
		expect(
			commandAt(commands, ['spec', 'alpha', 'beta']),
		).toBeUndefined();
		expect(
			commandAt(commands, ['spec', 'show', 'alpha']),
		).toBeUndefined();
		expect(screenAt(commands, ['spec', 'alpha', 'notes'])).toBe(shelf);
	});
});

describe('where words land', () => {
	test('through plain groups, the command words alone', () => {
		expect(landing(commands, ['dev', 'loud', 'roar'])).toEqual({
			command: roar,
			path: ['dev', 'loud', 'roar'],
			operands: [],
			read: 3,
		});
		expect(landing(commands, ['nope'])).toEqual({
			command: undefined,
			path: [],
			operands: [],
			read: 0,
		});
		expect(landing(commands, ['start', 'more'])).toMatchObject({
			command: start,
			read: 1,
		});
	});

	test("through an operand group, each operand it crosses typed, quoted or left out, a verb's name winning", () => {
		expect(
			landing(commands, ['spec', 'alpha', 'task', 'T02', 'claim']),
		).toEqual({
			command: claim,
			path: ['spec', 'task', 'claim'],
			operands: [
				{
					group: ['spec'],
					metavar: 'SPEC',
					word: 'alpha',
					quoted: false,
					at: 1,
				},
				{
					group: ['spec', 'task'],
					metavar: 'TASK',
					word: 'T02',
					quoted: false,
					at: 3,
				},
			],
			read: 5,
		});
		expect(landing(commands, ['spec', 'show'])).toEqual({
			command: show,
			path: ['spec', 'show'],
			operands: [
				{ group: ['spec'], metavar: 'SPEC', quoted: false, at: 1 },
			],
			read: 2,
		});
		expect(landing(commands, ['spec', '--', 'show', 'show'])).toEqual({
			command: show,
			path: ['spec', 'show'],
			operands: [
				{
					group: ['spec'],
					metavar: 'SPEC',
					word: 'show',
					quoted: true,
					at: 1,
				},
			],
			read: 4,
		});
	});

	test('stops at the first word it cannot place', () => {
		expect(landing(commands, ['spec', 'alpha', 'beta'])).toMatchObject({
			command: spec,
			path: ['spec'],
			read: 2,
		});
		expect(landing(commands, ['spec', '--'])).toMatchObject({
			command: spec,
			operands: [{ group: ['spec'], metavar: 'SPEC', quoted: false }],
			read: 1,
		});
		expect(
			landing(commands, ['spec', 'alpha', '--', 'x']),
		).toMatchObject({ command: spec, read: 2 });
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
		expect(isBuilt(spec)).toBe(false);
	});
});
