import { describe, expect, test } from 'bun:test';

import { string } from '../../args/index.ts';
import type { Route } from '../command.ts';
import { leavesOf, spelled } from '../tree/leaves.ts';
import { commands } from '../commands.ts';
import { config } from './fixture.ts';

const SPEC_SITE = { group: ['spec'], metavar: 'SPEC' };

const { leaf, group, operandGroup, notBuilt } = commands(config).over();

const nothing = () => ({ steps: [] });

const never = () => {
	throw new Error('a walk of the leaves loaded a route');
};

const built = [
	operandGroup({
		name: 'spec',
		description: 'Read one spec.',
		aliases: ['s'],
		operand: { metavar: 'SPEC', value: string({ metavar: 'SPEC' }) },
		over: ctx => ctx,
		commands: [
			leaf({ name: 'show', description: 'Show it.', plan: nothing }),
			group({
				name: 'task',
				description: 'Work on its tasks.',
				commands: [
					leaf({
						name: 'log',
						description: 'Log on it.',
						plan: nothing,
					}),
					leaf({
						name: 'move',
						description: 'Move it.',
						plan: notBuilt,
					}),
				],
			}),
		],
	}),
	leaf({ name: 'logs', description: 'Read the logs.', plan: nothing }),
];

const routes: Route[] = [
	{
		name: 'spec',
		description: 'Read one spec.',
		group: {
			operand: { metavar: 'SPEC' },
			whole: never,
			members: [
				{ name: 'show', description: 'Show it.' },
				{
					name: 'task',
					description: 'Work on its tasks.',
					group: {
						operand: { metavar: 'TASK' },
						whole: never,
						members: [
							{ name: 'log', description: 'Log on it.', load: never },
						],
					},
				},
			],
		},
	},
	{
		name: 'logs',
		description: 'Read the logs.',
		aliases: ['l'],
		load: never,
	},
];

describe('leavesOf', () => {
	test("answers every leaf of built parsers in the tree's order, each with its path, names, its groups' names, description and build state", () => {
		expect(leavesOf(built)).toEqual([
			{
				path: ['spec', 'show'],
				names: ['show'],
				groups: [['spec', 's']],
				operands: [SPEC_SITE],
				description: 'Show it.',
				built: true,
			},
			{
				path: ['spec', 'task', 'log'],
				names: ['log'],
				groups: [['spec', 's'], ['task']],
				operands: [SPEC_SITE],
				description: 'Log on it.',
				built: true,
			},
			{
				path: ['spec', 'task', 'move'],
				names: ['move'],
				groups: [['spec', 's'], ['task']],
				operands: [SPEC_SITE],
				description: 'Move it.',
				built: false,
			},
			{
				path: ['logs'],
				names: ['logs'],
				groups: [],
				operands: [],
				description: 'Read the logs.',
				built: true,
			},
		]);
	});

	test('answers the leaves of routes never loaded, each operand group on the way a site', () => {
		expect(leavesOf(routes)).toEqual([
			{
				path: ['spec', 'show'],
				names: ['show'],
				groups: [['spec']],
				operands: [SPEC_SITE],
				description: 'Show it.',
				built: true,
			},
			{
				path: ['spec', 'task', 'log'],
				names: ['log'],
				groups: [['spec'], ['task']],
				operands: [
					SPEC_SITE,
					{ group: ['spec', 'task'], metavar: 'TASK' },
				],
				description: 'Log on it.',
				built: true,
			},
			{
				path: ['logs'],
				names: ['logs', 'l'],
				groups: [],
				operands: [],
				description: 'Read the logs.',
				built: true,
			},
		]);
	});

	test('reads a route inside a built group as it stands, and one recorded as unbuilt as not built', () => {
		const held = group({
			name: 'infra',
			description: 'The machines.',
			commands: [
				{ name: 'up', description: 'Bring it up.', load: never },
				{
					name: 'down',
					description: 'Take it down.',
					load: never,
					unbuilt: true,
				},
			],
		});
		expect(
			leavesOf([held]).map(({ path, built }) => ({ path, built })),
		).toEqual([
			{ path: ['infra', 'up'], built: true },
			{ path: ['infra', 'down'], built: false },
		]);
	});
});

describe('spelled', () => {
	const [, log] = leavesOf(routes);
	if (log === undefined) throw new Error('the routes hold no log');

	test('writes a leaf from the program through each group, an operand as its metavar', () => {
		const [, shallow] = leavesOf(built);
		expect(shallow && spelled('pr', shallow)).toBe(
			'pr spec <SPEC> task log',
		);
		expect(spelled('pr', log)).toBe('pr spec <SPEC> task <TASK> log');
	});

	test("writes an operand as its fill, keyed by its group's path, and carries the rest, each quoted as a shell takes it", () => {
		expect(
			spelled(
				'pr',
				log,
				new Map([
					['spec', 'alpha'],
					['spec task', 'the first'],
				]),
				['--text', "it's done"],
			),
		).toBe("pr spec alpha task 'the first' log --text 'it'\\''s done'");
		expect(spelled('pr', log, new Map([['task', 'T01']]))).toBe(
			'pr spec <SPEC> task <TASK> log',
		);
	});
});
