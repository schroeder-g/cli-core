import { describe, expect, test } from 'bun:test';

import { string } from '@optique/core/valueparser';

import type { Context } from '../command.ts';
import {
	describeProgram,
	isCommandPath,
	leavesTouching,
} from '../describe.ts';
import type { ProgramDescription } from '../describe.ts';
import { commands } from '../program.ts';
import { config, nothing, session } from './fixture.ts';

const { leaf, group, operandGroup, program, replaces, appends } =
	commands(config, {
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
