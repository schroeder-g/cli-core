import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { runAsync } from '@optique/run';

import { landedAt } from '../landed.ts';
import { leavesOf } from '../leaves.ts';
import {
	misplaced,
	near,
	secretOptions,
	sitesFor,
	spellingsFor,
	takesWords,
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

/**
 * `spec [SPEC]` over `show` and `task [TASK] (claim | log)`, and
 * `logs`.
 */
const NESTED = [
	{
		name: 'spec',
		description: 'Read one spec.',
		group: {
			operand: { metavar: 'SPEC' },
			whole: () => {
				throw new Error('loaded');
			},
			members: [
				{ name: 'show', description: 'Show it.' },
				{
					name: 'task',
					description: 'Work on one task.',
					group: {
						operand: { metavar: 'TASK' },
						whole: () => {
							throw new Error('loaded');
						},
						members: [
							{ name: 'claim', description: 'Claim it.' },
							{ name: 'log', description: 'Log on it.' },
						],
					},
				},
			],
		},
	},
	{ name: 'logs', description: 'Read the logs.' },
] as const;

const SPEC = { group: ['spec'], metavar: 'SPEC' } as const;

const TASK = { group: ['spec', 'task'], metavar: 'TASK' } as const;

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

describe('secretOptions', () => {
	test('answers every name of an option whose name or metavar is a secret one, with its metavar, at any depth, and no flag', () => {
		expect([
			...secretOptions([
				{ type: 'command', name: 'deploy' },
				{
					type: 'optional',
					terms: [
						{
							type: 'option',
							names: ['-t', '--token'],
							metavar: 'TOKEN',
						},
					],
				},
				{
					type: 'exclusive',
					terms: [
						[{ type: 'option', names: ['--key'], metavar: 'PASSWORD' }],
						[{ type: 'option', names: ['--service'], metavar: 'S' }],
					],
				},
				{ type: 'option', names: ['--secret'] },
				{ type: 'argument', metavar: 'TOKEN' },
			]),
		]).toEqual([
			['-t', 'TOKEN'],
			['--token', 'TOKEN'],
			['--key', 'PASSWORD'],
		]);
	});
});

describe('spellingsFor', () => {
	const refusedRun = (
		argv: readonly string[],
		landing: Pick<RefusedRun['landing'], 'path' | 'read'>,
		over: Partial<RefusedRun> = {},
	): RefusedRun => {
		const valued = new Set(['--service', '--config']);
		return {
			program: 'fx',
			leaves: leavesOf(TREE),
			argv,
			valued,
			stands: landedAt(argv, valued),
			landing: { operands: [], ...landing },
			onLeaf: true,
			flags: ['--dry-run', '--config'],
			secrets: new Map(),
			...over,
		};
	};

	test('reads short options bundled as each its own, never as the refused one', () => {
		expect(
			spellingsFor(
				refusedRun(
					['dev', 'start', '-sq', '--frehs'],
					{ path: ['dev', 'start'], read: 2 },
					{ flags: ['-s', '--service', '--fresh', '-q', '--dry-run'] },
				),
			),
		).toEqual(['fx dev start -sq --fresh']);
	});

	test('spells nothing for a word a leaf refuses, a word after --, or a run wholly read', () => {
		const landing = { path: ['doctor'], read: 1 };
		for (const argv of [
			['doctor', 'stop'],
			['doctor', '--', '--frehs'],
			['doctor'],
		])
			expect(spellingsFor(refusedRun(argv, landing))).toEqual([]);
	});
});

describe('a misplaced operand, as the spellings read it', () => {
	const refusedRun = (
		argv: readonly string[],
		landing: RefusedRun['landing'],
		over: Partial<RefusedRun> = {},
	): RefusedRun => {
		const valued = new Set(['--config', '--owner']);
		return {
			program: 'pr',
			leaves: leavesOf(NESTED),
			argv,
			valued,
			stands: landedAt(argv, valued),
			landing,
			onLeaf: false,
			flags: ['--dry-run', '--config', '--owner'],
			secrets: new Map(),
			...over,
		};
	};

	const atSpec = (word: string, quoted = false, read = 2) =>
		({
			path: ['spec'],
			read,
			operands: [{ ...SPEC, word, quoted, at: 1 }],
		}) as const;

	test('spells a verb typed where the operand goes as every leaf of that name below the group, the words after it carried', () => {
		const run = refusedRun(
			['--dry-run', 'spec', 'log', '--text', 'a b'],
			atSpec('log'),
		);
		expect(misplaced(run)).toMatchObject({
			kind: 'verb',
			word: 'log',
			at: 2,
		});
		expect(spellingsFor(run)).toEqual([
			"pr --dry-run spec <SPEC> task <TASK> log --text 'a b'",
		]);
		expect(sitesFor(run)).toEqual([['spec'], ['spec', 'task']]);
		expect(
			spellingsFor({
				...run,
				fills: new Map([
					['spec', 'alpha'],
					['spec task', 'T 1'],
				]),
			}),
		).toEqual(["pr --dry-run spec alpha task 'T 1' log --text 'a b'"]);
		// A word past it that is no verb of the group stops the run there too.
		expect(
			spellingsFor(refusedRun(['spec', 'log', 'zzz'], atSpec('log'))),
		).toEqual(['pr spec <SPEC> task <TASK> log zzz']);
	});

	test('leaves a word that names no leaf below the group, one a -- quotes, and one a verb follows as the operand', () => {
		for (const run of [
			refusedRun(['spec', 'zzz'], atSpec('zzz')),
			refusedRun(['spec', 'logs'], atSpec('logs')),
			refusedRun(['spec', '--', 'log'], atSpec('log', true, 3)),
			refusedRun(['spec', 'log', 'show'], {
				path: ['spec', 'show'],
				read: 3,
				operands: [{ ...SPEC, word: 'log', quoted: false, at: 1 }],
			}),
		]) {
			expect(misplaced(run)).toBeUndefined();
			expect(spellingsFor(run)).toEqual([]);
			expect(sitesFor(run)).toEqual([]);
		}
	});

	test('spells an operand typed after its verb as the run with the word moved after its group, the innermost left out', () => {
		const onLeaf = { onLeaf: true, wordy: false };
		const shown = refusedRun(
			['spec', 'show', 'x', '--dry-run'],
			{
				path: ['spec', 'show'],
				read: 2,
				operands: [{ ...SPEC, quoted: false, at: 1 }],
			},
			onLeaf,
		);
		expect(misplaced(shown)).toMatchObject({
			kind: 'operand',
			word: 'x',
			at: 2,
			site: SPEC,
		});
		expect(spellingsFor(shown)).toEqual(['pr spec x show --dry-run']);
		expect(sitesFor(shown)).toEqual([]);
		const claimed = refusedRun(
			['spec', 'x', 'task', 'claim', '--owner', 'me', 'T 2'],
			{
				path: ['spec', 'task', 'claim'],
				read: 4,
				operands: [
					{ ...SPEC, word: 'x', quoted: false, at: 1 },
					{ ...TASK, quoted: false, at: 3 },
				],
			},
			onLeaf,
		);
		expect(misplaced(claimed)).toMatchObject({ site: TASK });
		expect(spellingsFor(claimed)).toEqual([
			"pr spec x task 'T 2' claim --owner me",
		]);
		// An operand above it left out is filled, or spelled by its metavar.
		const both = refusedRun(
			['-q', 'spec', 'task', 'claim', 'T02'],
			{
				path: ['spec', 'task', 'claim'],
				read: 3,
				operands: [
					{ ...SPEC, quoted: false, at: 1 },
					{ ...TASK, quoted: false, at: 2 },
				],
			},
			{ ...onLeaf, flags: ['-q'] },
		);
		expect(sitesFor(both)).toEqual([['spec']]);
		expect(spellingsFor(both)).toEqual([
			'pr -q spec <SPEC> task T02 claim',
		]);
		expect(
			spellingsFor({ ...both, fills: new Map([['spec', 'alpha']]) }),
		).toEqual(['pr -q spec alpha task T02 claim']);
		// A word that names a verb of the group moves behind a `--`.
		expect(
			spellingsFor(
				refusedRun(
					['spec', 'show', 'task'],
					{
						path: ['spec', 'show'],
						read: 2,
						operands: [{ ...SPEC, quoted: false, at: 1 }],
					},
					onLeaf,
				),
			),
		).toEqual(['pr spec -- task show']);
	});

	test("shows a secret option's value as its metavar in both spellings", () => {
		const secret = {
			valued: new Set(['--token']),
			stands: [2, 3],
			flags: ['--token'],
			secrets: new Map([['--token', 'TOKEN']]),
		};
		expect(
			spellingsFor(
				refusedRun(
					['--token', 'hunter2', 'spec', 'log'],
					{
						path: ['spec'],
						read: 2,
						operands: [{ ...SPEC, word: 'log', quoted: false, at: 1 }],
					},
					secret,
				),
			),
		).toEqual(['pr --token <TOKEN> spec <SPEC> task <TASK> log']);
		expect(
			spellingsFor(
				refusedRun(
					['--token', 'hunter2', 'spec', 'show', 'x'],
					{
						path: ['spec', 'show'],
						read: 2,
						operands: [{ ...SPEC, quoted: false, at: 1 }],
					},
					{ ...secret, stands: [2, 3, 4], onLeaf: true },
				),
			),
		).toEqual(['pr --token <TOKEN> spec x show']);
	});

	test('spells nothing for a stray word where the operand was typed, where the leaf reads words of its own, or past a --', () => {
		const typed = [{ ...SPEC, word: 'x', quoted: false, at: 1 }];
		const left = [{ ...SPEC, quoted: false, at: 1 }];
		for (const run of [
			refusedRun(
				['spec', 'x', 'show', 'y'],
				{ path: ['spec', 'show'], read: 3, operands: typed },
				{ onLeaf: true },
			),
			refusedRun(
				['spec', 'show', 'a', 'b'],
				{ path: ['spec', 'show'], read: 2, operands: left },
				{ onLeaf: true, wordy: true },
			),
			refusedRun(
				['spec', 'show', '--', 'x'],
				{ path: ['spec', 'show'], read: 2, operands: left },
				{ onLeaf: true },
			),
			refusedRun(
				['logs', 'x'],
				{ path: ['logs'], read: 1, operands: [] },
				{ onLeaf: true },
			),
		]) {
			expect(misplaced(run)).toBeUndefined();
			expect(spellingsFor(run)).toEqual([]);
		}
	});
});

describe('takesWords', () => {
	test('answers whether a usage reads a word of its own, however deep', () => {
		expect(
			takesWords([
				{ type: 'option', names: ['--fresh'] },
				{
					type: 'optional',
					terms: [{ type: 'argument', metavar: 'KEY' }],
				},
			]),
		).toBe(true);
		expect(
			takesWords([
				{ type: 'command', name: 'start' },
				{ type: 'option', names: ['--owner'], metavar: 'OWNER' },
			]),
		).toBe(false);
	});
});
