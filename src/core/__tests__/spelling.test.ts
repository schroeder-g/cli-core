import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { runAsync } from '@optique/run';

import { landedAt } from '../landed.ts';
import { leavesOf } from '../tree/leaves.ts';
import { markedSecret } from '../marks.ts';
import { spellingsFor, withoutHint } from '../help/spelling.ts';
import { near } from '../help/near.ts';
import {
	isSecretEntry,
	isSecretTerm,
	namesSecret,
	optionsOf,
	wordsTaken,
} from '../tree/options.ts';
import type { RefusedRun } from '../help/spelling.ts';
import { fixture } from './fixture.ts';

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

describe('the secret rule', () => {
	test('reads a secret from a credential word of a name or a metavar, and from no word that only holds one', () => {
		for (const [names, metavar] of [
			[['--api-key'], 'VALUE'],
			[['--auth'], 'VALUE'],
			[['--credential'], 'VALUE'],
			[['-p', '--pass'], 'VALUE'],
			[['--key'], 'VALUE'],
			[['--gh-token'], 'T'],
			[[], 'API_KEY'],
			[['--login'], 'CREDENTIALS'],
			[['--passwd'], 'VALUE'],
			[['--db-pwd'], 'VALUE'],
			[['--jwt'], 'VALUE'],
			[['--bearer'], 'VALUE'],
			[['--cookie'], 'VALUE'],
			[['--dsn'], 'VALUE'],
		] as const)
			expect([names, namesSecret(names, metavar)]).toEqual([
				names,
				true,
			]);
		for (const [names, metavar] of [
			[['--author'], 'NAME'],
			[['--passthrough'], undefined],
			[['--keyboard'], 'LAYOUT'],
			[['--bypass'], undefined],
			[[], 'BRANCH'],
		] as const)
			expect([names, namesSecret(names, metavar)]).toEqual([
				names,
				false,
			]);
	});

	test('holds for a term that takes a free value alone: a switch is a secret by no name and no mark, a choice by its mark alone', () => {
		const valued = {
			type: 'option',
			names: ['--sort-key'],
			metavar: 'KEY',
		} as const;
		const switched = { type: 'option', names: ['--no-auth'] } as const;
		const plain = {
			type: 'option',
			names: ['--with'],
			metavar: 'WORD',
		} as const;
		const chosen = { type: 'text', text: 'name, date' } as const;
		expect(
			[valued, switched, markedSecret(switched), plain].map(
				isSecretTerm,
			),
		).toEqual([true, false, false, false]);
		expect(isSecretTerm(markedSecret(plain))).toBe(true);
		expect(isSecretTerm({ type: 'argument', metavar: 'TOKEN' })).toBe(
			true,
		);
		expect(isSecretEntry({ term: valued })).toBe(true);
		expect(isSecretEntry({ term: valued, choices: [chosen] })).toBe(
			false,
		);
		expect(
			isSecretEntry({ term: markedSecret(valued), choices: [chosen] }),
		).toBe(true);
		expect(isSecretEntry({ term: switched })).toBe(false);
	});
});

describe('optionsOf', () => {
	test('answers every option name at any depth, which take a value and by what metavar, and which of those are secret: named so, or marked', () => {
		const { names, valued, secrets, whole } = optionsOf(
			[
				markedSecret({
					type: 'option',
					names: ['-w', '--with'],
					metavar: 'WORD',
				}),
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
			],
			['-h'],
		);
		expect(whole).toBe(true);
		for (const [name, metavar, secret] of [
			['-w', 'WORD', true],
			['--with', 'WORD', true],
			['-t', 'TOKEN', true],
			['--token', 'TOKEN', true],
			['--key', 'PASSWORD', true],
			['--service', 'S', false],
			['--secret', undefined, false],
			['-h', undefined, false],
		] as const)
			expect([
				name,
				names.has(name),
				valued.get(name),
				secrets.has(name),
			]).toEqual([name, true, metavar, secret]);
		expect(names.size).toBe(8);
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
			leaf: { words: 0 },
			verbs: [],
			options: () => optionsOf([], ['--dry-run', '--config']),
			...over,
		};
	};

	test('reads short options bundled as each its own, never as the refused one', () => {
		expect(
			spellingsFor(
				refusedRun(
					['dev', 'start', '-sq', '--frehs'],
					{ path: ['dev', 'start'], read: 2 },
					{
						options: () =>
							optionsOf(
								[
									{
										type: 'option',
										names: ['-s', '--service'],
										metavar: 'S',
									},
								],
								['--fresh', '-q', '--dry-run'],
							),
					},
				),
			),
		).toEqual(['fx dev start -sq --fresh']);
	});

	test('masks the value of an option named as a secret that the loaded usage does not hold', () => {
		expect(
			spellingsFor(
				refusedRun(
					['stop', '--token', 'S3CRET', '--api-token=abc', '--now'],
					{ path: [], read: 0 },
					{ leaf: undefined },
				),
			),
		).toEqual([
			'fx dev stop --token <VALUE> --api-token=<VALUE> --now',
		]);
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

describe('wordsTaken', () => {
	test('answers the most words a usage reads, however deep: one per argument, the most of its alternatives, and no end for one that repeats or passes through', () => {
		expect(
			wordsTaken([
				{ type: 'option', names: ['--fresh'] },
				{ type: 'argument', metavar: 'KIND' },
				{
					type: 'optional',
					terms: [{ type: 'argument', metavar: 'KEY' }],
				},
			]),
		).toBe(2);
		expect(
			wordsTaken([
				{ type: 'command', name: 'start' },
				{ type: 'option', names: ['--owner'], metavar: 'OWNER' },
			]),
		).toBe(0);
		expect(
			wordsTaken([
				{
					type: 'exclusive',
					terms: [
						[{ type: 'argument', metavar: 'ONE' }],
						[
							{ type: 'argument', metavar: 'ONE' },
							{ type: 'argument', metavar: 'TWO' },
						],
					],
				},
			]),
		).toBe(2);
		expect(
			wordsTaken([
				{
					type: 'multiple',
					terms: [{ type: 'argument', metavar: 'FILE' }],
					min: 0,
				},
			]),
		).toBe(Infinity);
		expect(wordsTaken([{ type: 'passthrough' }])).toBe(Infinity);
	});
});
