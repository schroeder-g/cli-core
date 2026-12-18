import { describe, expect, test } from 'bun:test';
import { formatUsage } from '@optique/core/usage';
import type { Usage } from '@optique/core/usage';

import { or } from '@optique/core/constructs';
import { command } from '@optique/core/primitives';

import {
	BUILDER,
	COMMANDS_SECTION,
	doc,
	FLAGS_SECTION,
	section,
	synopsis,
	withGlobals,
} from '../../index.ts';
import type { CommandParser, Context } from '../../index.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import { builders } from '../tree/builders.ts';
import { synopsisOver } from '../tree/synopsis.ts';
import { config, fixture } from './fixture.ts';

const dryRun: Usage[number] = {
	type: 'optional',
	terms: [{ type: 'option', names: ['--dry-run'] }],
};

const commands: Usage[number] = {
	type: 'exclusive',
	terms: [
		[
			{ type: 'command', name: 'start' },
			{ type: 'option', names: ['--fresh'] },
		],
		[{ type: 'command', name: 'stop' }],
	],
};

describe('the synopsis', () => {
	test('folds the commands into COMMAND [ARG...] after the flags', () => {
		expect(formatUsage('fx', synopsis([commands, dryRun]))).toBe(
			'fx [--dry-run] COMMAND [ARG...]',
		);
		expect(formatUsage('fx', synopsisOver([dryRun]))).toBe(
			'fx [--dry-run] COMMAND [ARG...]',
		);
	});

	test('keeps an operand sequenced before the commands before COMMAND', () => {
		const operand: Usage[number] = {
			type: 'optional',
			terms: [{ type: 'argument', metavar: 'SPEC' }],
		};
		expect(
			formatUsage(
				'fx',
				synopsis([
					{ type: 'sequence', terms: [operand, commands] },
					dryRun,
				]),
			),
		).toBe('fx [--dry-run] [SPEC] COMMAND [ARG...]');
	});

	test('leaves a usage naming no commands as it is', () => {
		const leaf: Usage = [
			dryRun,
			{ type: 'option', names: ['--fresh'] },
		];
		expect(synopsis(leaf)).toBe(leaf);
	});
});

describe('a group a program builds itself', () => {
	const { leaf, group } = builders<Context>();

	const nothing = () => ({ steps: [] });

	const members = () =>
		[
			leaf({ name: 'start', description: 'Start.', plan: nothing }),
			leaf({ name: 'stop', description: 'Stop.', plan: nothing }),
		] as const;

	const helpOf = async (dev: CommandParser) =>
		(
			await runCaptured(fixture.run, ['help', 'dev'], {
				load: hermetic(config),
				program: withGlobals(
					or(
						dev,
						leaf({ name: 'x', description: 'X.', plan: nothing }),
					),
				),
			})
		).stdout;

	test("shows the help page group() gives, through the root's synopsis and sections", async () => {
		const own = command(
			'dev',
			section(COMMANDS_SECTION, or(...members())),
			{ description: doc('Run it here.'), usageLine: synopsis },
		);
		const page = await helpOf(own);
		expect(page).toBe(
			await helpOf(
				group({
					name: 'dev',
					description: 'Run it here.',
					commands: members(),
				}),
			),
		);
		expect(page).toContain(`\n${COMMANDS_SECTION}:\n`);
		expect(page).toContain(`\n${FLAGS_SECTION}:\n`);
		expect(page).toMatch(/COMMAND \[ARG\.\.\.\]/);
	});

	test("the builder's leaf is BUILDER unless the program names another", async () => {
		const { stdout } = await runCaptured(fixture.run, ['--help'], {
			load: hermetic(config),
		});
		expect(stdout).toMatch(new RegExp(`\\n  ${BUILDER}\\s+Build`));
	});
});
