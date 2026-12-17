import { object } from '@optique/core/constructs';
import { optional } from '@optique/core/modifiers';
import { flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';
import { z } from 'zod';

import { hermetic, runCaptured } from '../../testing/index.ts';
import type { CapturedRunOptions, Run } from '../../testing/index.ts';
import { doc } from '../command.ts';
import type { Context, Operand } from '../command.ts';
import { defineConfig, numeral, verbatim } from '../config.ts';
import { Refusal } from '../errors.ts';
import { commands } from '../program.ts';
import type {
	DefinedProgram,
	ProgramSpec,
	RunProgramOptions,
} from '../program.ts';
import { STATE } from '../run.ts';
import type { StateFactory } from '../run.ts';

/** The routed group's manifest, as help shows it until the group loads. */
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

/**
 * A program over `spec` whose run holds what `state` builds, attached
 * through `STATE` as cli-core's own definer attaches it.
 */
export function stateful<C extends Context, S>(
	spec: ProgramSpec<C, FixtureConfig, S>,
	state?: StateFactory<S>,
): DefinedProgram<C, FixtureConfig, string, S> {
	const { program } = commands(config).over<C>();
	return program({ ...spec, [STATE]: state } as unknown as ProgramSpec<
		C,
		FixtureConfig
	>) as unknown as DefinedProgram<C, FixtureConfig, string, S>;
}

/** What one run of `trailing` records as it goes: its state. */
export type Trail = string[];

interface TrailContext extends Context {
	readonly trail: Trail;
}

interface TrailSpecContext extends TrailContext {
	readonly spec: Operand<string>;
}

const trailRoot = commands(config).over<TrailContext>();

const trailSpecs = commands(config).over<TrailSpecContext>();

/**
 * `fx spec SPEC note`, the group's screen at `spec SPEC`, and a
 * fallback that reads any other root word as a spec. Each step writes
 * its trail through `run.state`, and the refusal the screen ends on
 * prints it.
 */
export const trailing = stateful<TrailContext, Trail>(
	{
		name: 'fx',
		commands: [
			trailRoot.operandGroup({
				name: 'spec',
				description: 'Read one spec.',
				operand: {
					metavar: 'SPEC',
					value: string({ metavar: 'SPEC' }),
				},
				commands: [
					trailSpecs.leaf({
						name: 'note',
						description: 'Note it.',
						plan: () => ({
							readOnly: true,
							run: ctx => {
								ctx.trail.push(`note ${ctx.spec.word}`);
								return 0;
							},
						}),
					}),
				],
				over: (ctx, typed) => ({ ...ctx, spec: typed }),
				screen: async (ctx, program) => {
					await program.run(['spec', ctx.spec.word ?? '', 'note']);
					throw new Refusal('nothing left to open');
				},
			}),
		],
		fallback: {
			group: 'spec',
			lookup: (word, _ctx, _site, run) => {
				run.state.push(`fallback ${word}`);
				return { words: [word] };
			},
			explain: () => '',
		},
		refusal: ({ message }, write, run) =>
			write(`error: ${message} (${run.state.join(', ')})`),
		session: ({ run }) => ({
			context: base => ({ ...base, trail: run.state }),
		}),
	},
	() => [],
);
