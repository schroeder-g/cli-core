import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import type { Context } from '../command.ts';
import {
	describeProgram,
	isCommandPath,
	leavesTouching,
} from '../help/describe.ts';
import type { ProgramDescription } from '../help/describe.ts';
import { programs } from './programs.ts';
import { config, nothing, session } from './fixture.ts';

const { leaf, group, operandGroup, program, replaces, appends } =
	programs(config, {
		records: ['plot', 'seed', 'shed'],
	}).over<Context>();

const garden = program({
	name: 'gd',
	commands: [
		group({
			name: 'plot',
			description: 'Work a plot.',
			aliases: ['bed'],
			commands: [
				leaf({
					name: 'sow',
					description: 'Sow it.',
					effects: { reads: ['seed'], writes: replaces('plot') },
					plan: nothing,
				}),
				leaf({
					name: 'log',
					description: 'Log what was sown.',
					effects: { reads: ['plot'], writes: appends('plot') },
					plan: nothing,
				}),
			],
		}),
		operandGroup({
			name: 'row',
			description: 'Work one row.',
			operand: {
				metavar: 'ROW',
				value: string({ metavar: 'ROW' }),
				description: 'The row.',
			},
			commands: [
				leaf({
					name: 'count',
					description: 'Count its seed.',
					effects: { reads: ['seed'] },
					plan: nothing,
				}),
			],
			over: ctx => ctx,
		}),
		leaf({
			name: 'tidy',
			description: 'Tidy up.',
			effects: {},
			plan: nothing,
		}),
		leaf({ name: 'rest', description: 'Rest.', plan: nothing }),
	],
	session,
});

const orchardBuilders = programs(config, {
	records: ['tree', 'fruit'],
}).over<Context>();

const orchard = orchardBuilders.program({
	name: 'oc',
	commands: [
		orchardBuilders.leaf({
			name: 'pick',
			description: 'Pick the fruit.',
			effects: {
				reads: ['tree'],
				writes: orchardBuilders.appends('fruit'),
			},
			plan: nothing,
		}),
		orchardBuilders.leaf({
			name: 'prune',
			description: 'Look a tree over; cut it back under --hard.',
			args: object({ hard: option('--hard') }),
			effects: {
				reads: ['tree'],
				flags: { '--hard': orchardBuilders.removes('tree') },
			},
			plan: nothing,
		}),
		orchardBuilders.leaf({
			name: 'graft',
			description: 'Graft a tree, and again under --again.',
			args: object({ again: option('--again') }),
			effects: {
				writes: orchardBuilders.replaces('tree'),
				flags: { '--again': orchardBuilders.appends('tree') },
			},
			plan: nothing,
		}),
	],
	session,
});

const spellings = (leaves: readonly { readonly spelling: string }[]) =>
	leaves.map(({ spelling }) => spelling);

describe('leavesTouching', () => {
	test('answers the leaves that declare the record among those they read, in the tree’s order', async () => {
		const described = await describeProgram(garden);
		expect(
			spellings(leavesTouching(described, 'seed', 'reads')),
		).toEqual(['gd plot sow', 'gd row <ROW> count']);
		expect(
			spellings(leavesTouching(described, 'plot', 'reads')),
		).toEqual(['gd plot log']);
	});

	test('answers the leaves that declare the record among those they write, whatever the mode', async () => {
		const described = await describeProgram(garden);
		expect(
			spellings(leavesTouching(described, 'plot', 'writes')),
		).toEqual(['gd plot sow', 'gd plot log']);
		expect(leavesTouching(described, 'seed', 'writes')).toEqual([]);
	});

	test('answers none for a record no leaf declares, and takes no record that is none of the program’s', async () => {
		const described = await describeProgram(garden);
		expect(leavesTouching(described, 'shed', 'reads')).toEqual([]);
		// @ts-expect-error 'barn' is no record of the program
		expect(leavesTouching(described, 'barn', 'writes')).toEqual([]);
	});

	test('reads a description that was printed and parsed as it reads the one describeProgram answered', async () => {
		const printed = JSON.parse(
			JSON.stringify(await describeProgram(garden)),
		) as ProgramDescription;
		expect(
			spellings(leavesTouching(printed, 'plot', 'writes')),
		).toEqual(['gd plot sow', 'gd plot log']);
	});
});

describe('leavesTouching, of writes a flag adds', () => {
	test('counts a write under a flag as a write by default, apart from a read alone', async () => {
		const described = await describeProgram(orchard);
		expect(
			spellings(leavesTouching(described, 'tree', 'writes')),
		).toEqual(['oc prune', 'oc graft']);
		expect(
			spellings(leavesTouching(described, 'tree', 'reads')),
		).toEqual(['oc pick', 'oc prune']);
	});

	test('answers, with always, the leaves whose every run writes the record, and with flagged those that write it only under a flag', async () => {
		const described = await describeProgram(orchard);
		expect(
			spellings(leavesTouching(described, 'tree', 'writes', 'always')),
		).toEqual(['oc graft']);
		expect(
			spellings(leavesTouching(described, 'tree', 'writes', 'flagged')),
		).toEqual(['oc prune']);
		expect(
			spellings(leavesTouching(described, 'tree', 'writes', 'any')),
		).toEqual(['oc prune', 'oc graft']);
		expect(
			spellings(
				leavesTouching(described, 'fruit', 'writes', 'flagged'),
			),
		).toEqual([]);
	});

	test('reads a printed description as it reads the one answered, and takes no condition for a read, ignoring one where the type is cast away', async () => {
		const printed = JSON.parse(
			JSON.stringify(await describeProgram(orchard)),
		) as ProgramDescription<'tree' | 'fruit'>;
		expect(
			spellings(leavesTouching(printed, 'tree', 'writes', 'flagged')),
		).toEqual(['oc prune']);
		expect(
			spellings(
				// @ts-expect-error a flag adds writes alone, so a read takes no condition
				leavesTouching(printed, 'tree', 'reads', 'always'),
			),
		).toEqual(['oc pick', 'oc prune']);
	});
});

describe('isCommandPath', () => {
	test('holds for a leaf’s path and for a group’s, an operand left out', async () => {
		const described = await describeProgram(garden);
		for (const words of [
			['plot'],
			['plot', 'sow'],
			['row'],
			['row', 'count'],
			['tidy'],
			['completion'],
		])
			expect([words, isCommandPath(described, words)]).toEqual([
				words,
				true,
			]);
	});

	test('fails for no words, a word that names nothing, words past a leaf, an alias and an operand typed', async () => {
		const described = await describeProgram(garden);
		for (const words of [
			[],
			['shed'],
			['plot', 'sow', 'deep'],
			['sow'],
			['bed'],
			['row', 'north', 'count'],
			['plot sow'],
		])
			expect([words, isCommandPath(described, words)]).toEqual([
				words,
				false,
			]);
	});
});
