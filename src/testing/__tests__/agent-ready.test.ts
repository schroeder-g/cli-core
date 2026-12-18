import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { optional } from '@optique/core/modifiers';
import { argument, flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import {
	config,
	fixture,
	nothing,
	session,
} from '../../core/__tests__/fixture.ts';
import { doc } from '../../core/command.ts';
import type { Context, Operand } from '../../core/command.ts';
import { programs } from '../../core/__tests__/programs.ts';
import type { DefinedProgram } from '../../core/program.ts';
import { assertAgentReady } from '../index.ts';

interface StageContext extends Context {
	readonly stage: Operand<string>;
}

const NO_EFFECTS =
	'declares no effects: `effects: {}` declares that it has none';

const NO_RECORDS =
	'its leaves declare effects and it was given no records: `cli({ config, records })` names them';

const { leaf, group, operandGroup, program } = programs(config).over<
	Context,
	string
>();

const kept = programs(config, { records: ['ledger'] }).over<Context>();

const staged = programs(config).over<StageContext, string>();

const told = { description: doc('Told.') };

const deploy = staged.leaf({
	name: 'deploy',
	description: 'Deploy to it.',
	plan: nothing,
});

const over = (ctx: Context, typed: Operand<string>): StageContext => ({
	...ctx,
	stage: typed,
});

/** Every part described, under a group, and no effects declared. */
const described = program({
	name: 'ds',
	commands: [
		group({
			name: 'branch',
			description: 'Work on a branch.',
			commands: [
				leaf({
					name: 'push',
					description: 'Push it.',
					args: object({
						force: flag('--force', told),
						remote: optional(option('-r', '--remote', string(), told)),
						branch: argument(string({ metavar: 'BRANCH' }), told),
					}),
					plan: nothing,
				}),
			],
		}),
		operandGroup({
			name: 'env',
			description: 'Work in one environment.',
			operand: {
				metavar: 'ENV',
				value: string({ metavar: 'ENV' }),
				description: 'The environment.',
			},
			commands: [deploy],
			over,
		}),
	],
	session,
});

const undescribedLeaf = program({
	name: 'ul',
	commands: [
		leaf({ name: 'land', description: '', plan: nothing }),
		leaf({ name: 'push', description: 'Push it.', plan: nothing }),
	],
	session,
});

const undescribedFields = program({
	name: 'uf',
	commands: [
		leaf({
			name: 'push',
			description: 'Push it.',
			args: object({
				force: flag('--force'),
				remote: optional(
					option('-r', '--remote', string({ metavar: 'REMOTE' })),
				),
				onto: optional(
					option('--onto', string({ metavar: 'BASE' }), told),
				),
				branch: argument(string({ metavar: 'BRANCH' })),
			}),
			plan: nothing,
		}),
		operandGroup({
			name: 'env',
			description: 'Work in one environment.',
			operand: { metavar: 'ENV', value: string({ metavar: 'ENV' }) },
			commands: [deploy],
			over,
		}),
	],
	session,
});

const ledger = (
	name: string,
	lint: { readonly effects?: Readonly<Record<never, never>> },
) =>
	kept.program({
		name,
		commands: [
			kept.group({
				name: 'ledger',
				description: 'Keep the ledger.',
				commands: [
					kept.leaf({
						name: 'read',
						description: 'Read it.',
						effects: { reads: ['ledger'] },
						plan: nothing,
					}),
					kept.leaf({
						name: 'lint',
						description: 'Lint it.',
						...lint,
						plan: nothing,
					}),
				],
			}),
		],
		session,
	});

const none = programs(config, { records: [] }).over<Context>();

const emptyAlone = none.program({
	name: 'ea',
	commands: [
		none.leaf({
			name: 'explain',
			description: 'Explain it.',
			effects: {},
			plan: nothing,
		}),
		none.leaf({ name: 'lint', description: 'Lint it.', plan: nothing }),
	],
	session,
});

/** Its records a type alone: no list was given where it was configured. */
const typedAlone = program({
	name: 'ta',
	commands: [
		leaf({
			name: 'read',
			description: 'Read it.',
			effects: { reads: ['ledger'] },
			plan: nothing,
		}),
		leaf({
			name: 'explain',
			description: 'Explain it.',
			effects: {},
			plan: nothing,
		}),
	],
	session,
});

/**
 * The message `assertAgentReady` throws, a line each; none where it
 * passes.
 */
const thrownBy = <C extends Context, T, R extends string>(
	asserted: DefinedProgram<C, T, R>,
): Promise<string[]> =>
	assertAgentReady(asserted).then(
		() => [],
		(error: unknown) => {
			if (!(error instanceof Error)) throw error;
			return error.message.split('\n');
		},
	);

describe('assertAgentReady', () => {
	test('passes on the fixture program', async () => {
		await assertAgentReady(fixture);
	});

	test('names a leaf with an empty description', async () => {
		expect(await thrownBy(undescribedLeaf)).toEqual([
			'ul is not described for an agent:',
			'  ul land: has no description',
		]);
	});

	test('names each flag, argument and operand with no description beside its leaf, in one error', async () => {
		expect(await thrownBy(undescribedFields)).toEqual([
			'uf is not described for an agent:',
			'  uf push: --force has no description',
			'  uf push: -r/--remote has no description',
			'  uf push: BRANCH has no description',
			'  uf env <ENV> deploy: ENV has no description',
		]);
	});

	test('names a leaf that declares no effects once another declares them', async () => {
		expect(await thrownBy(ledger('lg', {}))).toEqual([
			'lg is not described for an agent:',
			`  lg ledger lint: ${NO_EFFECTS}`,
		]);
	});

	test('takes effects: {} as declared, and as asking them of every other leaf', async () => {
		expect(await thrownBy(ledger('lg', { effects: {} }))).toEqual([]);
		expect(await thrownBy(emptyAlone)).toEqual([
			'ea is not described for an agent:',
			`  ea lint: ${NO_EFFECTS}`,
		]);
	});

	test('names a program whose leaves declare effects and which was given no records', async () => {
		expect(await thrownBy(typedAlone)).toEqual([
			'ta is not described for an agent:',
			`  ta: ${NO_RECORDS}`,
		]);
	});

	test('passes on a described program, and requires no effects where no leaf of its own declares them', async () => {
		expect(await thrownBy(described)).toEqual([]);
	});
});
