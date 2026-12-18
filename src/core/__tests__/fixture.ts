import { object } from '@optique/core/constructs';
import { optional } from '@optique/core/modifiers';
import { flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';
import { z } from 'zod';

import { hermetic, runCaptured } from '../../testing/index.ts';
import type { CapturedRunOptions, Run } from '../../testing/index.ts';
import { doc } from '../command.ts';
import type { Context } from '../command.ts';
import { defineConfig, numeral, verbatim } from '../config.ts';
import { commands } from '../program.ts';
import type { RunProgramOptions } from '../program.ts';

/** The routed group's manifest, as help shows it until the group loads. */
/** Whether `A` and `B` are one type, as the compiler judges it. */
export type Equal<A, B> =
	(<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2
		? true
		: false;

export const LAZY = {
	name: 'infra',
	description: 'A group loaded on demand.',
	leaves: { up: 'Bring it up.', down: 'Take it down.' },
};

/** The records the fixture's leaves read and write. */
const FIXTURE_RECORDS = ['config', 'service'] as const;

/** Each time the routed group loaded. */
export const LOADS: string[] = [];

export const nothing = () => Promise.resolve({ steps: [] });

const environment = option('-e', '--env', string({ metavar: 'ENV' }), {
	description: doc('The environment it works in.'),
});

const services = option(
	'-s',
	'--service',
	string({ metavar: 'SERVICES' }),
	{ description: doc('The services it starts.') },
);

export const config = defineConfig({
	name: 'fixture',
	envPrefix: 'FIXTURE_',
	schema: z
		.strictObject({
			greeting: z.string().default('hello'),
			port: z.number().int().optional(),
		})
		.prefault({}),
	variables: {
		GREETING: {
			path: ['greeting'],
			read: verbatim,
			description: 'How it greets.',
		},
		PORT: { path: ['port'], read: numeral },
	},
});

/** The records the fixture's leaves read and write. */
export type FixtureRecord = (typeof FIXTURE_RECORDS)[number];

const { leaf, group, program } = commands(config, {
	records: FIXTURE_RECORDS,
}).over<Context>();

export type FixtureConfig = typeof config.defaults;

export const session = () => ({
	context: (base: Context) => ({ ...base, root: process.cwd() }),
});

/**
 * A program over the base context: a routed group, a group whose leaves
 * take a valued option and a flag, and a leaf.
 */
export const fixture = program({
	name: 'fx',
	brief: 'Fixes things.',
	description: 'A fixture over every kind of command the core offers.',
	footer: 'Each command explains itself under fx help COMMAND.',
	commands: [
		{
			name: LAZY.name,
			description: LAZY.description,
			group: {
				members: Object.entries(LAZY.leaves).map(
					([name, description]) => ({ name, description }),
				),
				whole: () => {
					LOADS.push(LAZY.name);
					return group({
						name: LAZY.name,
						description: LAZY.description,
						commands: [
							leaf({
								name: 'up',
								description: LAZY.leaves.up,
								args: object({ environment }),
								effects: {
									reads: ['config'],
									writes: [{ record: 'service', mode: 'appends' }],
								},
								plan: nothing,
							}),
							leaf({
								name: 'down',
								description: LAZY.leaves.down,
								effects: {
									writes: [{ record: 'service', mode: 'removes' }],
								},
								plan: nothing,
							}),
						],
					});
				},
			},
		},
		group({
			name: 'dev',
			description: 'Run it here.',
			commands: [
				leaf({
					name: 'start',
					description: 'Start it.',
					args: object({
						services: optional(services),
						fresh: flag('--fresh', {
							description: doc('Start from nothing.'),
						}),
					}),
					effects: {
						reads: ['config'],
						writes: [{ record: 'service', mode: 'replaces' }],
					},
					plan: nothing,
				}),
				leaf({
					name: 'stop',
					description: 'Stop it.',
					effects: { writes: [{ record: 'service', mode: 'removes' }] },
					plan: nothing,
				}),
			],
			screen: ctx => {
				ctx.stdout.write('the dev screen\n');
				return 0;
			},
		}),
		leaf({
			name: 'doctor',
			description: 'Check it.',
			args: object({ environment: optional(environment) }),
			effects: { reads: ['config', 'service'] },
			plan: nothing,
		}),
	],
	session,
});

/** One run of the fixture off a terminal, hermetic to the home's config. */
export const run = (
	argv: readonly string[],
	opts: RunProgramOptions<Context, FixtureConfig> = {},
	capturing?: CapturedRunOptions,
): Promise<Run> =>
	runCaptured(
		fixture.run,
		argv,
		{
			load: hermetic(config),
			...opts,
		},
		capturing,
	);
