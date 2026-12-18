import { describe, expect, test } from 'bun:test';

import { hermetic, runCaptured } from '../../testing/index.ts';
import { isBuilt } from '../tree/builders.ts';
import type { Context, GroupManifest } from '../command.ts';
import { describeProgram } from '../help/describe.ts';
import { Refusal } from '../errors.ts';
import { programs } from './programs.ts';
import { config, nothing, session } from './fixture.ts';

const SHED: GroupManifest = {
	name: 'shed',
	description: 'Keep the tools.',
	aliases: ['hut'],
	leaves: { open: 'Open it.', lock: 'Lock it.' },
	groups: {
		rack: {
			name: 'rack',
			description: 'Hang the tools.',
			leaves: { hang: 'Hang one.' },
		},
	},
};

const { leaf, program, refusingGroup, notBuilt } = programs(config, {
	records: ['plot'],
}).over<Context>();

const closed = () => {
	throw new Refusal('the shed is closed for the winter');
};

const shed = refusingGroup(SHED, notBuilt);

const garden = program({
	name: 'gd',
	commands: [
		shed,
		leaf({
			name: 'sow',
			description: 'Sow a plot.',
			effects: { reads: ['plot'] },
			plan: nothing,
		}),
	],
	session,
});

const wintering = program({
	name: 'wn',
	commands: [refusingGroup({ ...SHED, groups: undefined }, closed)],
	session,
});

const run = (of: typeof garden, argv: readonly string[]) =>
	runCaptured(of.run, argv, { load: hermetic(config) });

describe('refusingGroup', () => {
	test('builds the group a manifest names: each leaf by its word and description, each nested group under it, in the manifest’s order', async () => {
		const { leaves, groups } = await describeProgram(garden);
		expect(
			leaves
				.filter(({ core }) => core !== true)
				.map(({ spelling, description, built, effects }) => [
					spelling,
					description,
					built,
					effects,
				]),
		).toEqual([
			['gd shed open', 'Open it.', false, {}],
			['gd shed lock', 'Lock it.', false, {}],
			['gd shed rack hang', 'Hang one.', false, {}],
			['gd sow', 'Sow a plot.', true, { reads: ['plot'] }],
		]);
		expect(groups).toEqual([
			{
				path: ['shed'],
				description: 'Keep the tools.',
				aliases: ['hut'],
				screen: false,
			},
			{
				path: ['shed', 'rack'],
				description: 'Hang the tools.',
				screen: false,
			},
		]);
	});

	test('plans every leaf by the planner given: notBuilt marks the group and each leaf, and a run of one is refused', async () => {
		expect(isBuilt(shed)).toBe(false);
		expect((await run(garden, ['--help'])).stdout).toContain(
			'Keep the tools. (not built)',
		);
		expect((await run(garden, ['shed', '--help'])).stdout).toContain(
			'Open it. (not built)',
		);
		expect(await run(garden, ['shed', 'rack', 'hang'])).toMatchObject({
			code: 2,
			stderr: expect.stringContaining('not built yet') as string,
		});
		expect(await run(garden, ['hut', 'lock'])).toMatchObject({
			code: 2,
		});
	});

	test('takes any planner that refuses: its leaves are built, and each run is refused in its words', async () => {
		expect(
			(await run(wintering, ['shed', '--help'])).stdout,
		).not.toContain('(not built)');
		expect(await run(wintering, ['shed', 'open'])).toMatchObject({
			code: 2,
			stdout: '',
			stderr: expect.stringContaining(
				'the shed is closed for the winter',
			) as string,
		});
	});

	test('keeps what a manifest says is not built: a leaf marked or named false in leavesBuilt is planned by notBuilt and marked once, whatever planner the rest take', async () => {
		const mixed = program({
			name: 'mx',
			commands: [
				refusingGroup(
					{
						name: 'shed',
						description: 'Keep the tools. (not built)',
						built: false,
						leaves: {
							open: 'Open it.',
							lock: 'Lock it.',
							sweep: 'Sweep it. (not built)',
						},
						leavesBuilt: { open: true, lock: false, sweep: false },
					},
					closed,
				),
			],
			session,
		});
		const { leaves } = await describeProgram(mixed);
		expect(
			leaves
				.filter(({ core }) => core !== true)
				.map(({ spelling, description, built }) => [
					spelling,
					description,
					built,
				]),
		).toEqual([
			['mx shed open', 'Open it.', true],
			['mx shed lock', 'Lock it.', false],
			['mx shed sweep', 'Sweep it.', false],
		]);
		const { stdout } = await run(mixed, ['shed', '--help']);
		expect(stdout).toContain('Sweep it. (not built)');
		expect(stdout).not.toContain('(not built) (not built)');
		expect(await run(mixed, ['shed', 'lock'])).toMatchObject({
			code: 2,
			stderr: expect.stringContaining('not built yet') as string,
		});
		expect(await run(mixed, ['shed', 'open'])).toMatchObject({
			code: 2,
			stderr: expect.stringContaining(
				'the shed is closed for the winter',
			) as string,
		});
	});

	test('refuses a manifest whose groups hold one under a key that is not its name', () => {
		expect(() =>
			refusingGroup(
				{
					...SHED,
					groups: {
						rail: {
							name: 'rack',
							description: 'Hang the tools.',
							leaves: { hang: 'Hang one.' },
						},
					},
				},
				notBuilt,
			),
		).toThrow(
			'shed holds the group rack under the key rail: a manifest keys each group by its name',
		);
	});

	test('refuses a manifest that names no leaf, as group does, and one that names an operand', () => {
		expect(() =>
			refusingGroup(
				{ name: 'bare', description: 'Holds nothing.', leaves: {} },
				notBuilt,
			),
		).toThrow('bare holds no command');
		expect(() =>
			refusingGroup(
				{ ...SHED, operand: { metavar: 'TOOL' } },
				notBuilt,
			),
		).toThrow(
			'shed reads an operand, TOOL: refusingGroup builds no operand group',
		);
	});
});
