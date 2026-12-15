import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { optional } from '@optique/core/modifiers';
import { argument, flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import {
	config,
	nothing,
	session,
} from '../../core/__tests__/fixture.ts';
import { doc } from '../../core/command.ts';
import type { Context, Operand } from '../../core/command.ts';
import { commands } from '../../core/program.ts';
import type { DefinedProgram } from '../../core/program.ts';
import { assertAgentReady } from '../index.ts';

interface StageContext extends Context {
	readonly stage: Operand<string>;
}

const { leaf, group, operandGroup, program } = commands(config).over<
	Context,
	string
>();

const staged = commands(config).over<StageContext, string>();

const described = { description: doc('Told.') };

/** A tree that declares no effects, with every kind of gap. */
const gaps = program({
	name: 'gp',
	commands: [
		leaf({ name: 'land', description: '', plan: nothing }),
		leaf({
			name: 'push',
			description: 'Push it.',
			args: object({
				force: flag('--force'),
				remote: optional(
					option('-r', '--remote', string({ metavar: 'REMOTE' })),
				),
				onto: optional(
					option('--onto', string({ metavar: 'BASE' }), described),
				),
				branch: argument(string({ metavar: 'BRANCH' })),
			}),
			plan: nothing,
		}),
		operandGroup({
			name: 'env',
			description: 'Work in one environment.',
			operand: { metavar: 'ENV', value: string({ metavar: 'ENV' }) },
			commands: [
				staged.leaf({
					name: 'deploy',
					description: 'Deploy to it.',
					plan: nothing,
				}),
			],
			over: (ctx, typed) => ({ ...ctx, stage: typed }),
		}),
	],
	session,
});

/** A tree where one leaf declares effects. */
const declaring = program({
	name: 'dc',
	commands: [
		group({
			name: 'ledger',
			description: 'Keep the ledger.',
			commands: [
				leaf({
					name: 'read',
					description: 'Read it.',
					effects: { reads: ['ledger'] },
					plan: nothing,
				}),
				leaf({ name: 'lint', description: 'Lint it.', plan: nothing }),
				leaf({
					name: 'explain',
					description: 'Explain it.',
					effects: {},
					plan: nothing,
				}),
			],
		}),
	],
	session,
});

const misnamed = program({
	name: 'mn',
	commands: [
		leaf({
			name: 'sync',
			description: 'Sync it.',
			effects: {
				reads: ['the ledger', ''],
				writes: ['board', { record: 'board', mode: 'removes' }],
			},
			plan: nothing,
		}),
	],
	session,
});

/**
 * The failures `assertAgentReady` names, one a line; none where it
 * passes.
 */
const failures = <C extends Context, T>(
	program: DefinedProgram<C, T>,
): Promise<string[]> =>
	assertAgentReady(program).then(
		() => [],
		(error: unknown) => {
			if (!(error instanceof Error)) throw error;
			return error.message.split('\n').slice(1);
		},
	);

describe('assertAgentReady', () => {
	test('names a leaf with an empty description', async () => {
		expect(await failures(gaps)).toContain(
			'  gp land: has no description',
		);
	});

	test('names a flag with no description beside its leaf', async () => {
		const lines = await failures(gaps);
		expect(lines).toContain('  gp push: --force has no description');
		expect(lines).toContain(
			'  gp push: -r/--remote has no description',
		);
		expect(lines.join('\n')).not.toContain('--onto');
	});

	test('names an operand and an argument with no description beside its leaf', async () => {
		const lines = await failures(gaps);
		expect(lines).toContain('  gp push: BRANCH has no description');
		expect(lines).toContain(
			'  gp env <ENV> deploy: ENV has no description',
		);
	});

	test('names a leaf that declares no effects once one leaf declares them, and not one that declares none to name', async () => {
		const lines = await failures(declaring);
		expect(lines).toContain('  dc ledger lint: declares no effects');
		expect(lines.join('\n')).not.toContain('dc ledger read');
		expect(lines.join('\n')).not.toContain('dc ledger explain');
	});

	test('requires no effects of a tree where no leaf declares them', async () => {
		expect((await failures(gaps)).join('\n')).not.toContain('effects');
	});

	test('names a record a help line cannot hold, and one listed twice', async () => {
		const lines = await failures(misnamed);
		expect(lines).toContain(
			'  mn sync: reads "the ledger", a name a comma, a parenthesis or a space breaks',
		);
		expect(lines).toContain('  mn sync: reads a record with no name');
		expect(lines).toContain('  mn sync: writes "board" twice');
	});

	test('reports several failures in one error, under the program named', async () => {
		const thrown = await assertAgentReady(gaps).then(
			() => undefined,
			(error: unknown) => error,
		);
		expect(thrown).toBeInstanceOf(Error);
		const [head, ...lines] = (thrown as Error).message.split('\n');
		expect(head).toBe('gp is not described for an agent:');
		expect(lines.length).toBeGreaterThanOrEqual(5);
	});
});
