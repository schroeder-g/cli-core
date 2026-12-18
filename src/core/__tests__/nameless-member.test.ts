import { describe, expect, test } from 'bun:test';

import { map } from '@optique/core/modifiers';
import { argument } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import { overriding } from '../../args/copy.ts';
import {
	assertAgentReady,
	candidates,
	hermetic,
	runCaptured,
} from '../../testing/index.ts';
import type { CommandParser } from '../command.ts';
import { describeProgram } from '../help/describe.ts';
import { leavesOf } from '../tree/leaves.ts';
import { programs } from './programs.ts';
import { config, nothing, session } from './fixture.ts';

const { leaf, program } = programs(config).over();

const word = overriding(string({ metavar: 'WORD' }), {
	*suggest(prefix: string) {
		for (const text of ['north', 'south'])
			if (text.startsWith(prefix)) yield { kind: 'literal', text };
	},
});

const hidden = argument(word, { hidden: 'help' });

/**
 * A root member that names no command: it reads no word of any run, and
 * a TAB at the root offers what it suggests beside the commands.
 */
const slot: CommandParser = map(
	overriding(hidden, {
		parse: () => ({
			success: false,
			consumed: 0,
			error: [{ type: 'text', text: 'left to a command' }],
		}),
	}),
	(read): never => {
		throw new Error(`the slot read ${read}`);
	},
);

const sow = leaf({
	name: 'sow',
	description: 'Sow a plot.',
	plan: nothing,
});

const garden = program({
	name: 'gd',
	commands: [sow, slot],
	session,
});

const run = (argv: readonly string[]) =>
	runCaptured(garden.run, argv, { load: hermetic(config) });

describe('a root member that names no command', () => {
	test('is no leaf: the walk of the leaves leaves it out', () => {
		expect(leavesOf([sow, slot]).map(({ path }) => path)).toEqual([
			['sow'],
		]);
	});

	test('is left out of the description, which describeProgram and help --json answer', async () => {
		const { leaves, groups } = await describeProgram(garden);
		expect(leaves.map(({ spelling }) => spelling)).toEqual([
			'gd sow',
			'gd completion',
		]);
		expect(groups).toEqual([]);
		const printed = await run(['help', '--json']);
		expect(printed).toMatchObject({ code: 0, stderr: '' });
		expect(JSON.parse(printed.stdout)).toEqual(
			await describeProgram(garden),
		);
	});

	test('is listed by neither help --all nor a search, and asks nothing of assertAgentReady', async () => {
		expect((await run(['help', '--all'])).stdout.split('\n')).toEqual([
			'gd sow         Sow a plot.',
			'gd completion  Generate shell completion script or provide completions.',
			'',
		]);
		expect(await run(['help', 'plot'])).toMatchObject({
			code: 0,
			stdout: 'gd sow  Sow a plot.\n',
		});
		await assertAgentReady(garden);
	});

	test('still runs the commands beside it and offers what it suggests on a TAB at the root', async () => {
		expect(await run(['sow'])).toMatchObject({ code: 0 });
		const offered = candidates(
			(await run(['completion', 'zsh', ''])).stdout,
		).map(({ name }) => name);
		expect(offered).toContain('sow');
		expect(offered).toContain('north');
	});
});
