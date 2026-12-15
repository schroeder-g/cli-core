import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { flag } from '@optique/core/primitives';

import { hermetic, runCaptured } from '../../testing/index.ts';
import type { Context } from '../command.ts';
import { effectLines, effectsOf } from '../effects.ts';
import type { Effects, Write } from '../effects.ts';
import { commands } from '../program.ts';
import { config, run } from './fixture.ts';

type Kept = 'spec' | 'task' | 'handoff' | 'board';

const OWN_FOOTER = 'The leaf closes its own page.';

const APPENDED: Write<Kept> = { record: 'handoff', mode: 'appends' };

const DECLARED: Effects<Kept> = {
	reads: ['spec', 'task'],
	writes: [APPENDED, { record: 'board', mode: 'replaces' }],
};

const { leaf, program } = commands(config).over<Context, Kept>();

const nothing = () => ({ steps: [] });

const land = leaf({
	name: 'land',
	description: 'Land it.',
	footer: OWN_FOOTER,
	args: object({ force: flag('--force') }),
	effects: DECLARED,
	plan: nothing,
});

const drop = leaf({
	name: 'drop',
	description: 'Drop it.',
	effects: { writes: ['task', { record: 'board', mode: 'removes' }] },
	plan: nothing,
});

const show = leaf({
	name: 'show',
	description: 'Show it.',
	effects: { reads: ['spec'] },
	plan: nothing,
});

const plain = leaf({
	name: 'plain',
	description: 'Declares nothing.',
	footer: OWN_FOOTER,
	plan: nothing,
});

const empty = leaf({
	name: 'empty',
	description: 'Declares that it touches nothing.',
	effects: {},
	plan: nothing,
});

const kept = program({
	name: 'kp',
	footer: 'The program closes every page.',
	commands: [land, drop, show, plain, empty],
	session: () => ({ context: base => base }),
});

const help = async (name: string) =>
	(
		await runCaptured(kept.run, [name, '--help'], {
			load: hermetic(config),
		})
	).stdout;

describe("a leaf's declared effects", () => {
	test('print on the help page as a Reads: line and a Writes: line, after its flags and before its own footer', async () => {
		const page = await help('land');
		expect(page).toContain(
			[
				'',
				'',
				'Reads: spec, task',
				'Writes: handoff (appends), board (replaces)',
				'',
				OWN_FOOTER,
				'',
				'The program closes every page.',
				'',
				'Exit codes: ',
			].join('\n'),
		);
		expect(page.indexOf('--force')).toBeGreaterThan(-1);
		expect(page.indexOf('--force')).toBeLessThan(
			page.indexOf('Reads: '),
		);
		expect(effectsOf(land)).toEqual(DECLARED);
	});

	test('name a write given as a bare record on the help page with no mode', async () => {
		const page = await help('drop');
		expect(page).toContain(
			'\n\nWrites: task, board (removes)\n\nThe program closes every page.',
		);
		expect(page).not.toContain('Reads:');
	});

	test('print one line alone on the help page where the leaf only reads', async () => {
		const page = await help('show');
		expect(page).toContain(
			'\n\nReads: spec\n\nThe program closes every page.',
		);
		expect(page).not.toContain('Writes:');
	});

	test('print neither line on the help page of a leaf that declares none', async () => {
		const page = await help('plain');
		expect(page).not.toContain('Reads:');
		expect(page).not.toContain('Writes:');
		expect(page).toContain(
			`\n\n${OWN_FOOTER}\n\nThe program closes every page.`,
		);
		expect(effectsOf(plain)).toBeUndefined();
	});

	test('print neither line on the help page of a leaf with effects: {}, which effectsOf still answers as {}', async () => {
		const page = await help('empty');
		expect(page).not.toContain('Reads:');
		expect(page).not.toContain('Writes:');
		expect(effectsOf(empty)).toEqual({});
		expect(effectLines({ reads: [], writes: [] })).toEqual([]);
	});

	test("print on the help page of the fixture's leaves, a routed one once it loads", async () => {
		expect((await run(['dev', 'start', '--help'])).stdout).toContain(
			'\n\nReads: config\nWrites: service (replaces)\n\n',
		);
		expect((await run(['infra', 'down', '--help'])).stdout).toContain(
			'\n\nWrites: service (removes)\n\n',
		);
		expect((await run(['doctor', '--help'])).stdout).toContain(
			'\n\nReads: config, service\n\n',
		);
	});

	test('name only the records the program names: any other fails to type-check', () => {
		const stray = leaf({
			name: 'stray',
			description: 'Reads a record the program does not keep.',
			// @ts-expect-error 'ledger' is no record of Kept
			effects: { reads: ['ledger'] },
			plan: nothing,
		});
		expect(effectsOf(stray)).toEqual({ reads: ['ledger'] });
	});
});
