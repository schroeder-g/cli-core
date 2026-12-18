import { describe, expect, test } from 'bun:test';

import { hermetic, runCaptured } from '../../testing/index.ts';
import { nameOf } from '../command.ts';
import type { Context } from '../command.ts';
import { describeProgram } from '../help/describe.ts';
import type {
	LeafDescription,
	ProgramDescription,
} from '../help/describe.ts';
import { programs } from './programs.ts';
import { config, nothing, session } from './fixture.ts';

const RECORDS = ['plot', 'seed'] as const;

type Kept = (typeof RECORDS)[number];

const kept = programs(config, { records: RECORDS }).over<Context>();

const { leaf, group, program } = kept;

/** A leaf as code that is not type-checked may declare one. */
const untyped = leaf as (spec: {
	readonly name: string;
	readonly description: string;
	readonly effects: unknown;
	readonly plan: typeof nothing;
}) => unknown;

const untypedOf = (built: unknown) => built as typeof untyped;

const sow = leaf({
	name: 'sow',
	description: 'Sow a plot.',
	effects: {
		reads: ['seed'],
		writes: [{ record: 'plot', mode: 'replaces' }],
	},
	plan: nothing,
});

const garden = program({
	name: 'gd',
	commands: [
		group({
			name: 'plot',
			description: 'Work a plot.',
			commands: [sow],
		}),
	],
	session,
});

const unnamed = programs(config)
	.over<Context, Kept>()
	.program({
		name: 'un',
		commands: [
			programs(config)
				.over<Context, Kept>()
				.leaf({
					name: 'sow',
					description: 'Sow a plot.',
					effects: { reads: ['seed'] },
					plan: nothing,
				}),
		],
		session,
	});

describe("a program's records, given as a value where its commands are configured", () => {
	test('are the only ones a leaf declares: any other fails to type-check and is refused when the leaf is built', () => {
		expect(() =>
			leaf({
				name: 'reap',
				description: 'Reads a record the program does not keep.',
				// @ts-expect-error 'shed' is no record of the program
				effects: { reads: ['shed'] },
				plan: nothing,
			}),
		).toThrow(
			"reap declares the record shed, which is none of the program's: plot, seed",
		);
		expect(() =>
			untyped({
				name: 'raze',
				description: 'Writes a record the program does not keep.',
				effects: { writes: [{ record: 'shed', mode: 'removes' }] },
				plan: nothing,
			}),
		).toThrow(
			"raze declares the record shed, which is none of the program's: plot, seed",
		);
	});

	test('are inferred from a list given in place, with no `as const`', () => {
		const inferred = programs(config, {
			records: ['bed', 'hose'],
		}).over<Context>();
		const water = inferred.leaf({
			name: 'water',
			description: 'Water a bed.',
			effects: { reads: ['hose'] },
			plan: nothing,
		});
		expect(nameOf(water)).toBe('water');
		expect(() =>
			inferred.leaf({
				name: 'weed',
				description: 'Reads a record the program does not keep.',
				// @ts-expect-error 'plot' is no record of this program
				effects: { reads: ['plot'] },
				plan: nothing,
			}),
		).toThrow('weed declares the record plot');
	});

	test('are named by none where the list is empty: a leaf that declares one is refused in those words', () => {
		expect(() =>
			untypedOf(programs(config, { records: [] }).over<Context>().leaf)(
				{
					name: 'reap',
					description: 'Reads a record of a program that keeps none.',
					effects: { reads: ['shed'] },
					plan: nothing,
				},
			),
		).toThrow(
			'reap declares the record shed, and the program was given no records',
		);
	});

	test('hold a leaf built without the list: the program refuses it as it is defined, and a routed one as it loads', async () => {
		const loose = programs(config).over<Context, Kept>();
		const stray = untypedOf(loose.leaf)({
			name: 'raze',
			description: 'Reads a record the program does not keep.',
			effects: { reads: ['shed'] },
			plan: nothing,
		}) as typeof sow;
		expect(() =>
			program({
				name: 'gd',
				commands: [
					group({
						name: 'plot',
						description: 'Work a plot.',
						commands: [sow, stray],
					}),
				],
				session,
			}),
		).toThrow(
			"plot raze declares the record shed, which is none of the program's: plot, seed",
		);
		const routed = program({
			name: 'gd',
			commands: [
				sow,
				{
					name: 'raze',
					description: 'Reads a record the program does not keep.',
					load: () => stray,
				},
			],
			session,
		});
		await expect(describeProgram(routed)).rejects.toThrow(
			"raze declares the record shed, which is none of the program's: plot, seed",
		);
	});

	test('are refused where the list names one twice', () => {
		expect(() =>
			programs(config, { records: ['plot', 'seed', 'plot'] }),
		).toThrow('records names plot twice');
	});

	test('may be narrowed by over, and never widened', () => {
		const fewer = kept.leaf;
		const narrowed = programs(config, { records: RECORDS }).over<
			Context,
			'seed'
		>();
		const read = narrowed.leaf({
			name: 'count',
			description: 'Count the seed.',
			effects: { reads: ['seed'] },
			plan: nothing,
		});
		// @ts-expect-error 'shed' is no record the list holds
		programs(config, { records: RECORDS }).over<Context, 'shed'>();
		expect([nameOf(read), typeof fewer]).toEqual(['count', 'function']);
	});

	test('are listed by describeProgram and by help --json, in the order given', async () => {
		const described = await describeProgram(garden);
		expect(described.records).toEqual(['plot', 'seed']);
		expect(Object.keys(described)).toEqual([
			'version',
			'name',
			'exits',
			'variables',
			'records',
			'globals',
			'groups',
			'leaves',
		]);
		for (const argv of [
			['help', '--json'],
			['help', 'plot', '--json'],
		]) {
			const { stdout } = await runCaptured(garden.run, argv, {
				load: hermetic(config),
			});
			expect(
				(JSON.parse(stdout) as ProgramDescription).records,
			).toEqual(['plot', 'seed']);
		}
	});

	test('are absent from the description of a program that names them as a type alone', async () => {
		const described = await describeProgram(unnamed);
		expect('records' in described).toBe(false);
		expect(described.leaves[0]?.effects).toEqual({ reads: ['seed'] });
	});

	test('type the description: its records, and each leaf’s effects, are of the union', async () => {
		const described: ProgramDescription<Kept> =
			await describeProgram(garden);
		const records: readonly Kept[] | undefined = described.records;
		const [first]: readonly LeafDescription<Kept>[] = described.leaves;
		const reads: readonly Kept[] | undefined = first?.effects?.reads;
		const written: Kept | undefined =
			first?.effects?.writes?.[0]?.record;
		// @ts-expect-error a description over Kept is none over another union
		const other: ProgramDescription<'shed'> = described;
		expect([records, reads, written, other.name]).toEqual([
			['plot', 'seed'],
			['seed'],
			'plot',
			'gd',
		]);
	});

	test('are not shared with the description: changing what it answered changes no later answer', async () => {
		const described = await describeProgram(garden);
		(described.records as Kept[]).pop();
		expect((await describeProgram(garden)).records).toEqual([
			'plot',
			'seed',
		]);
	});
});
