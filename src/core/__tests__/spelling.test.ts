import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { runAsync } from '@optique/run';

import { leavesOf } from '../leaves.ts';
import {
	near,
	optionNames,
	spellingsFor,
	withoutHint,
} from '../spelling.ts';
import type { RefusedRun } from '../spelling.ts';
import { fixture } from './fixture.ts';

/** The fixture's dev group and its doctor, as routes never loaded. */
const TREE = [
	{
		name: 'dev',
		description: 'Run it here.',
		group: {
			whole: () => {
				throw new Error('loaded');
			},
			members: [
				{ name: 'start', description: 'Start it.' },
				{ name: 'stop', description: 'Stop it.' },
			],
		},
	},
	{ name: 'doctor', description: 'Check it.' },
];

/** What Optique writes to stderr for `args` it refuses, as one text. */
async function optiqueRefusal(
	args: readonly string[],
	colors = false,
): Promise<string> {
	const lines: string[] = [];
	const exited = new Error('exited');
	try {
		await runAsync(fixture.build(), {
			programName: 'fx',
			args,
			colors,
			contexts: [],
			aboveError: 'none',
			stderr: line => lines.push(line),
			errorExitCode: 2,
			onExit: () => {
				throw exited;
			},
		});
	} catch (error) {
		if (error !== exited) throw error;
	}
	return lines.join('\n');
}

describe('near', () => {
	const verbs = ['log', 'land', 'show', 'status', 'claim'];

	test('finds a name one swap away, and one a letter short', () => {
		expect(near('lgo', verbs)).toEqual(['log']);
		expect(near('stauts', verbs)).toEqual(['status']);
		expect(near('clam', verbs)).toEqual(['claim']);
	});

	test('finds nothing for a word far from every name, however short the names', () => {
		expect(near('x', verbs)).toEqual([]);
		expect(near('foo', verbs)).toEqual([]);
		expect(near('l', ['log'])).toEqual([]);
	});

	test('answers every near name in the order given, never the word itself', () => {
		expect(near('logs', ['lags', 'logs', 'log', 'show'])).toEqual([
			'lags',
			'log',
		]);
	});
});

describe('withoutHint', () => {
	test('names the hint paragraph Optique appends to a refused command and a refused option, and leaves the base error alone', async () => {
		const command = await optiqueRefusal(['dev', 'stpo']);
		expect(command).toBe(
			'Error: Unexpected option or argument: "stpo".\n\nDid you mean `stop`?',
		);
		expect(withoutHint(command)).toBe(
			'Error: Unexpected option or argument: "stpo".',
		);
		const option = await optiqueRefusal(['dev', 'start', '--fres']);
		expect(option).toBe(
			'Error: Unexpected option or argument: "--fres".\n\nDid you mean `--fresh`?',
		);
		expect(withoutHint(option)).toBe(
			'Error: Unexpected option or argument: "--fres".',
		);
	});

	test('cuts a hint of several names, and one styled for a terminal', async () => {
		const several = await optiqueRefusal(['dev', 'stot']);
		expect(several).toContain('Did you mean one of these?');
		expect(withoutHint(several)).toBe(
			'Error: Unexpected option or argument: "stot".',
		);
		const styled = await optiqueRefusal(['dev', 'stpo'], true);
		expect(styled).not.toBe(stripVTControlCharacters(styled));
		expect(stripVTControlCharacters(withoutHint(styled))).toBe(
			'Error: Unexpected option or argument: stpo.',
		);
	});

	test('answers text that ends on no hint as it is', () => {
		for (const text of [
			'Unexpected option or argument: "x".',
			'one paragraph\n\nand another',
			'Did you mean `log`?',
		])
			expect(withoutHint(text)).toBe(text);
	});
});

describe('optionNames', () => {
	test("answers every option name of a leaf's usage, valued or not", () => {
		expect(
			optionNames([
				{ type: 'command', name: 'start' },
				{
					type: 'optional',
					terms: [
						{
							type: 'option',
							names: ['-s', '--service'],
							metavar: 'S',
						},
					],
				},
				{ type: 'option', names: ['--fresh'] },
				{ type: 'argument', metavar: 'KEY' },
			]),
		).toEqual(['-s', '--service', '--fresh']);
	});
});

describe('spellingsFor', () => {
	const refusedRun = (
		argv: readonly string[],
		landing: RefusedRun['landing'],
		over: Partial<RefusedRun> = {},
	): RefusedRun => ({
		program: 'fx',
		leaves: leavesOf(TREE),
		argv,
		valued: new Set(['--service', '--config']),
		landing,
		onLeaf: false,
		flags: ['--dry-run', '--config'],
		takes: token => ['--dry-run', '--config'].includes(token),
		...over,
	});

	test('spells a word refused at a group as every leaf of that name, the words after it carried', () => {
		expect(
			spellingsFor(
				refusedRun(['--dry-run', 'stop', '--now', 'a b'], {
					path: [],
					read: 0,
				}),
			),
		).toEqual(["fx dev stop --now 'a b'"]);
	});

	test('spells a word near a command of the group it was typed at, a group to its name', () => {
		expect(
			spellingsFor(
				refusedRun(['dev', 'stpo'], { path: ['dev'], read: 1 }),
			),
		).toEqual(['fx dev stop']);
		expect(
			spellingsFor(refusedRun(['dve', 'stop'], { path: [], read: 0 })),
		).toEqual(['fx dev stop']);
		expect(
			spellingsFor(
				refusedRun(['dev', 'doctro'], { path: ['dev'], read: 1 }),
			),
		).toEqual([]);
	});

	test('spells a refused option as each near one the run takes there, its value kept', () => {
		const onStart = {
			onLeaf: true,
			flags: ['-s', '--service', '--fresh', '--dry-run', '--config'],
			takes: (token: string) =>
				['-s', '--service', '--fresh', '--dry-run'].includes(token),
		};
		const landing = { path: ['dev', 'start'], read: 2 };
		expect(
			spellingsFor(
				refusedRun(['dev', 'start', '--servce=db'], landing, onStart),
			),
		).toEqual(['fx dev start --service=db']);
		expect(
			spellingsFor(
				refusedRun(
					['dev', 'start', '--service', '--frehs', '--frehs'],
					landing,
					onStart,
				),
			),
		).toEqual(['fx dev start --service --frehs --fresh']);
		expect(
			spellingsFor(
				refusedRun(['dev', 'start', '-x'], landing, onStart),
			),
		).toEqual([]);
		// `-s` and `-q` bundled are each the run's own.
		expect(
			spellingsFor(
				refusedRun(['dev', 'start', '-sq', '--frehs'], landing, {
					...onStart,
					takes: token => token === '-q' || onStart.takes(token),
				}),
			),
		).toEqual(['fx dev start -sq --fresh']);
	});

	test('spells nothing for a word a leaf refuses, a word after --, or a run wholly read', () => {
		const onLeaf = { onLeaf: true };
		expect(
			spellingsFor(
				refusedRun(
					['doctor', 'stop'],
					{ path: ['doctor'], read: 1 },
					onLeaf,
				),
			),
		).toEqual([]);
		expect(
			spellingsFor(
				refusedRun(
					['doctor', '--', '--frehs'],
					{ path: ['doctor'], read: 1 },
					onLeaf,
				),
			),
		).toEqual([]);
		expect(
			spellingsFor(
				refusedRun(['doctor'], { path: ['doctor'], read: 1 }, onLeaf),
			),
		).toEqual([]);
	});
});
