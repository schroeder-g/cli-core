import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { message } from '@optique/core/message';
import { optional, withDefault } from '@optique/core/modifiers';
import type { Mode, Parser } from '@optique/core/parser';
import { argument, flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import { copyOf } from '../../args/copy.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import { nameOf } from '../command.ts';
import type { Context } from '../command.ts';
import { describeProgram } from '../help/describe.ts';
import { effectsOf } from '../effects.ts';
import type { Effects, FlagOf, Write } from '../effects.ts';
import { programs } from './programs.ts';
import { config, run } from './fixture.ts';

type Kept = (typeof RECORDS)[number];

const OWN_FOOTER = 'The leaf closes its own page.';

const APPENDED: Write<Kept> = { record: 'handoff', mode: 'appends' };

const DECLARED: Effects<Kept> = {
	reads: ['spec', 'task'],
	writes: [APPENDED, { record: 'board', mode: 'replaces' }],
};

const DECLARED_FILE: Effects<Kept> = {
	reads: ['spec'],
	writes: [APPENDED, { record: 'board', mode: 'replaces' }],
};

const PARAGRAPHS = 'First paragraph.\n\nSecond paragraph.';

const LINES = ['First, kept.', '  indented', '', 'after a blank'];

const CLOSING = '\n\nThe program closes every page.\n\nExit codes: ';

const FORCE = object({ force: flag('--force') });

/** A flag, a valued option that may be absent, and two that are none. */
const FIXING = object({
	fix: option('--fix'),
	dryOut: option('--dry-out'),
	apply: optional(option('--apply', string({ metavar: 'PLAN' }))),
	label: withDefault(option('--label', string()), 'none'),
	target: argument(string({ metavar: 'TARGET' })),
});

const RECORDS = ['spec', 'task', 'handoff', 'board'] as const;

const { leaf, group, program, writing, replaces, appends, removes } =
	programs(config, { records: RECORDS }).over<Context>();

const nothing = () => ({ steps: [] });

const reading = (name: string, footer?: string | readonly string[]) =>
	leaf({
		name,
		description: `Does ${name}.`,
		footer,
		effects: { reads: ['spec'] },
		plan: nothing,
	});

/** Args that report a footer of their own, as a program's wrapper may. */
const footed = Object.defineProperty(copyOf(FORCE), 'getDocFragments', {
	value: (...args: Parameters<typeof FORCE.getDocFragments>) => ({
		...FORCE.getDocFragments(...args),
		footer: message`The args close the page.`,
	}),
});

const land = leaf({
	name: 'land',
	description: 'Land it.',
	footer: OWN_FOOTER,
	args: FORCE,
	effects: DECLARED,
	plan: nothing,
});

const drop = leaf({
	name: 'drop',
	description: 'Drop it.',
	effects: { writes: [...appends('task'), ...removes('board')] },
	plan: nothing,
});

const fix = leaf({
	name: 'fix',
	description: 'Check it, and fix it under --fix.',
	args: FIXING,
	effects: {
		reads: ['spec'],
		flags: {
			'--fix': [...replaces('handoff', 'board'), ...appends('task')],
			'--apply': removes('board'),
		},
	},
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
	commands: [
		land,
		drop,
		fix,
		leaf({
			name: 'mend',
			description: 'Writes, and writes more under --fix.',
			args: FIXING,
			effects: {
				writes: appends('task'),
				flags: { '--fix': replaces('board'), '--dry-out': [] },
			},
			plan: nothing,
		}),
		leaf({
			name: 'unflagged',
			description: 'Declares an empty set of flags.',
			args: FIXING,
			effects: { reads: ['spec'], flags: {} },
			plan: nothing,
		}),
		show,
		plain,
		empty,
		leaf({
			name: 'listless',
			description: 'Declares two empty lists.',
			effects: { reads: [], writes: [] },
			plan: nothing,
		}),
		reading('paragraphs', PARAGRAPHS),
		reading('lined', LINES),
		reading('unlined', []),
		leaf({
			name: 'footed',
			description: 'Takes args that report a footer.',
			footer: OWN_FOOTER,
			args: footed,
			effects: { reads: ['spec'] },
			plan: nothing,
		}),
	],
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

	test('name each write on the help page with its mode, and print no Reads: line where the leaf only writes', async () => {
		const page = await help('drop');
		expect(page).toContain(
			'\n\nWrites: task (appends), board (removes)\n\nThe program closes every page.',
		);
		expect(page).not.toContain('Reads:');
	});

	test('take no write that names no mode: a bare record fails to type-check and is refused when the leaf is built', () => {
		expect(() =>
			leaf({
				name: 'bare',
				description: 'Writes a record and says not how.',
				// @ts-expect-error a write names its mode
				effects: { writes: ['task'] },
				plan: nothing,
			}),
		).toThrow(
			'bare declares a write of task with no mode: replaces, appends or removes',
		);
		expect(() =>
			leaf({
				name: 'vague',
				description: 'Writes a record in a mode there is none of.',
				// @ts-expect-error 'edits' is no mode
				effects: { writes: [{ record: 'task', mode: 'edits' }] },
				plan: nothing,
			}),
		).toThrow(
			'vague declares a write of task with no mode: replaces, appends or removes',
		);
	});

	test('refuse a write that is no object in the same words, naming what was given', () => {
		for (const [given, named] of [
			[null, 'null'],
			[undefined, 'undefined'],
			[7, '7'],
			[{}, 'undefined'],
		] as const)
			expect(() =>
				leaf({
					name: 'hollow',
					description: 'Writes what is no record.',
					// @ts-expect-error a write names its record and its mode
					effects: { writes: [given] },
					plan: nothing,
				}),
			).toThrow(
				`hollow declares a write of ${named} with no mode: replaces, appends or removes`,
			);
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

	test('print neither line on the help page of a leaf with effects: {} or with empty lists, which effectsOf still answers', async () => {
		for (const name of ['empty', 'listless']) {
			const page = await help(name);
			expect(page).not.toContain('Reads:');
			expect(page).not.toContain('Writes:');
		}
		expect(effectsOf(empty)).toEqual({});
	});

	test("print on the help page a paragraph above the leaf's own footer, which keeps its paragraphs and its lines", async () => {
		expect(await help('paragraphs')).toContain(
			`\n\nReads: spec\n\n${PARAGRAPHS}${CLOSING}`,
		);
		expect(await help('lined')).toContain(
			`\n\nReads: spec\n\n${LINES.join('\n')}${CLOSING}`,
		);
		expect(await help('unlined')).toContain(
			`\n\nReads: spec${CLOSING}`,
		);
	});

	test("print on the help page above a footer the args report, which Optique prints in place of the leaf's own", async () => {
		const page = await help('footed');
		expect(page).toContain(
			`\n\nReads: spec\n\nThe args close the page.${CLOSING}`,
		);
		expect(page).not.toContain(OWN_FOOTER);
	});

	test('print on the help page of a routed leaf once it loads', async () => {
		expect((await run(['infra', 'down', '--help'])).stdout).toContain(
			'\n\nWrites: service (removes)\n\n',
		);
	});

	test('are kept as declared: a list changed after the leaf is built changes neither the page nor effectsOf', async () => {
		const reads: Kept[] = ['spec'];
		const late = leaf({
			name: 'late',
			description: 'Declares a list that changes later.',
			effects: { reads },
			plan: nothing,
		});
		reads.push('task');
		expect(effectsOf(late)).toEqual({ reads: ['spec'] });
	});
});

describe("the writes of a leaf's effects, built by their mode", () => {
	test('are one write per record named, in the mode the builder is of', () => {
		expect(replaces('board')).toEqual([
			{ record: 'board', mode: 'replaces' },
		]);
		expect(appends('handoff', 'task')).toEqual([
			{ record: 'handoff', mode: 'appends' },
			{ record: 'task', mode: 'appends' },
		]);
		expect(removes()).toEqual([]);
		expect(writing('removes')('spec')).toEqual([
			{ record: 'spec', mode: 'removes' },
		]);
	});

	test("are typed to the program's records: any other fails to type-check", () => {
		// @ts-expect-error 'ledger' is no record of Kept
		const stray: readonly Write<Kept>[] = replaces('ledger');
		// @ts-expect-error 'edits' is no mode
		const vague = writing('edits');
		expect([stray.length, typeof vague]).toEqual([1, 'function']);
	});

	test('are declared as writes written by hand are', () => {
		const built = leaf({
			name: 'file',
			description: 'File it.',
			effects: {
				reads: ['spec'],
				writes: [...appends('handoff'), ...replaces('board')],
			},
			plan: nothing,
		});
		expect(effectsOf(built)).toEqual(DECLARED_FILE);
	});
});

describe("a program's records, named once as over's second type", () => {
	test('are the only ones a leaf reads or writes: any other fails to type-check', () => {
		const typed = programs(config).over<Context, Kept>();
		const strays = [
			typed.leaf({
				name: 'reads',
				description: 'Reads a record the program does not keep.',
				// @ts-expect-error 'ledger' is no record of Kept
				effects: { reads: ['ledger'] },
				plan: nothing,
			}),
			typed.leaf({
				name: 'replaces',
				description: 'Replaces a record the program does not keep.',
				// @ts-expect-error 'ledger' is no record of Kept
				effects: { writes: [{ record: 'ledger', mode: 'replaces' }] },
				plan: nothing,
			}),
		];
		expect(strays.map(nameOf)).toEqual(['reads', 'replaces']);
	});

	test('hold across builder sets: a command built over other records joins neither a group nor the program, which refuses it where the type is cast away, and one built over fewer joins both', () => {
		const unnamed = programs(config)
			.over()
			.leaf({
				name: 'unnamed',
				description: 'Built over any record.',
				effects: { reads: ['ledger'] },
				plan: nothing,
			});
		const fewer = programs(config)
			.over<Context, 'spec'>()
			.leaf({
				name: 'fewer',
				description: 'Built over one of the records.',
				effects: { reads: ['spec'] },
				plan: nothing,
			});
		const few = group({
			name: 'few',
			description: 'Holds a command over fewer records.',
			commands: [fewer],
		});
		const any = group({
			name: 'any',
			description: 'Holds a command over any record.',
			// @ts-expect-error a command over any record is none over Kept
			commands: [unnamed],
		});
		const whole = program({
			name: 'wh',
			commands: [few, fewer],
			session: () => ({ context: base => base }),
		});
		expect(nameOf(any)).toBe('any');
		expect(typeof whole.run).toBe('function');
		expect(() =>
			program({
				name: 'wh',
				// @ts-expect-error a command over any record is none over Kept
				commands: [few, fewer, unnamed],
				session: () => ({ context: base => base }),
			}),
		).toThrow(
			"unnamed declares the record ledger, which is none of the program's: spec, task, handoff, board",
		);
	});
});

describe("a leaf's writes under a flag", () => {
	test('print on the help page as a Writes with <flag>: line per flag, in the order declared, after the Reads: line', async () => {
		expect(await help('fix')).toContain(
			[
				'',
				'',
				'Reads: spec',
				'Writes with --fix: handoff (replaces), board (replaces), task (appends)',
				'Writes with --apply: board (removes)',
				'',
				'The program closes every page.',
			].join('\n'),
		);
	});

	test("print after the leaf's own Writes: line, and a flag with no write prints none", async () => {
		const page = await help('mend');
		expect(page).toContain(
			'\n\nWrites: task (appends)\nWrites with --fix: board (replaces)\n\nThe program closes every page.',
		);
		expect(page).not.toContain('Writes with --dry-out');
		expect(await help('unflagged')).toContain(
			'\n\nReads: spec\n\nThe program closes every page.',
		);
	});

	test('are kept as declared, apart from the writes a run makes whatever its flags', () => {
		const under = [...replaces('board')];
		const late = leaf({
			name: 'late',
			description: 'Declares a flag whose writes change later.',
			args: FIXING,
			effects: { flags: { '--fix': under } },
			plan: nothing,
		});
		under.push(...appends('task'));
		expect(effectsOf(late)).toEqual({
			flags: { '--fix': [{ record: 'board', mode: 'replaces' }] },
		});
		expect(effectsOf(fix)?.writes).toBeUndefined();
	});

	test('are described by describeProgram and help --json under flags, beside reads and writes', async () => {
		const leaves = (await describeProgram(kept)).leaves;

		const effectsAt = (name: string) =>
			leaves.find(({ path }) => path[0] === name)?.effects;

		expect(effectsAt('fix')).toEqual({
			reads: ['spec'],
			flags: {
				'--fix': [
					{ record: 'handoff', mode: 'replaces' },
					{ record: 'board', mode: 'replaces' },
					{ record: 'task', mode: 'appends' },
				],
				'--apply': [{ record: 'board', mode: 'removes' }],
			},
		});
		expect(Object.keys(effectsAt('fix')?.flags ?? {})).toEqual([
			'--fix',
			'--apply',
		]);
		expect(effectsAt('mend')).toEqual({
			writes: [{ record: 'task', mode: 'appends' }],
			flags: {
				'--fix': [{ record: 'board', mode: 'replaces' }],
				'--dry-out': [],
			},
		});
		expect(effectsAt('unflagged')).toEqual({
			reads: ['spec'],
			flags: {},
		});
		expect(effectsAt('land')).toEqual(DECLARED);
		const { stdout } = await runCaptured(
			kept.run,
			['help', 'fix', '--json'],
			{ load: hermetic(config) },
		);
		expect(JSON.parse(stdout).leaves[0].effects).toEqual(
			effectsAt('fix'),
		);
	});

	test('leave effects that key no flag passing as before, through a helper generic over its args too', () => {
		const wrapped = <M extends Mode, A extends Record<string, unknown>>(
			args: Parser<M, A, unknown>,
			effects: Effects<Kept>,
		) =>
			leaf({
				name: 'wrapped',
				description: 'Built by a helper.',
				args,
				effects,
				plan: nothing,
			});

		expect(effectsOf(wrapped(FIXING, DECLARED_FILE))).toEqual(
			DECLARED_FILE,
		);
	});

	test('are found by help <word> as the records the leaf always writes are', async () => {
		const { stdout } = await runCaptured(
			kept.run,
			['help', 'handoff'],
			{
				load: hermetic(config),
			},
		);
		expect(stdout).toContain('kp fix');
		expect(stdout).toContain('kp land');
		expect(stdout).not.toContain('kp mend');
	});

	test("are keyed by the leaf's own flags: a key that is a boolean or may be absent, as typed, a camel-cased key in kebab case", () => {
		type Flags = FlagOf<{
			fix: boolean;
			dryOut: boolean;
			apply: string | undefined;
			label: string;
			counted: number;
			forced: true;
		}>;

		const flags: Flags[] = ['--fix', '--dry-out', '--apply'];
		// @ts-expect-error a value with a default is no flag
		const labelled: Flags = '--label';
		// @ts-expect-error a key is spelled in kebab case
		const camel: Flags = '--dryOut';
		// @ts-expect-error a value that is never absent is no flag
		const forced: Flags = '--forced';
		// @ts-expect-error args that parse no object have no flag
		const none: FlagOf<string> = '--length';
		expect(flags).toEqual(['--fix', '--dry-out', '--apply']);
		expect([labelled, camel, forced, none]).toHaveLength(4);
	});

	test('name no flag the leaf lacks: it fails to type-check and is refused as the leaf is built', () => {
		expect(() =>
			// @ts-expect-error --fixed is no flag of the leaf
			leaf({
				name: 'stray',
				description: 'Writes under a flag it has not.',
				args: FIXING,
				effects: { flags: { '--fixed': replaces('board') } },
				plan: nothing,
			}),
		).toThrow(
			'stray declares writes under --fixed, which is none of its flags: --fix, --dry-out, --apply, --label',
		);
		expect(() =>
			leaf({
				name: 'bare',
				description: 'Takes no flag and writes under one.',
				// @ts-expect-error a leaf with no args has no flag
				effects: { flags: { '--fix': replaces('board') } },
				plan: nothing,
			}),
		).toThrow('bare declares writes under --fix, and it has no flag');
		// @ts-expect-error --label has a default, so giving it turns nothing on
		const labelled = leaf({
			name: 'labelled',
			description: 'Writes under an option that is no flag.',
			args: FIXING,
			effects: { flags: { '--label': replaces('board') } },
			plan: nothing,
		});
		expect(nameOf(labelled)).toBe('labelled');
	});

	test("name only the program's records, each write with its mode, refused as the leaf is built where the type is cast away", () => {
		expect(() =>
			// @ts-expect-error 'ledger' is no record of Kept
			leaf({
				name: 'ledger',
				description: 'Writes a record the program does not keep.',
				args: FIXING,
				effects: {
					flags: { '--fix': [{ record: 'ledger', mode: 'replaces' }] },
				},
				plan: nothing,
			}),
		).toThrow(
			"ledger declares the record ledger, which is none of the program's: spec, task, handoff, board",
		);
		expect(() =>
			// @ts-expect-error a write names its mode
			leaf({
				name: 'vague',
				description: 'Writes under a flag and says not how.',
				args: FIXING,
				effects: { flags: { '--fix': ['board'] } },
				plan: nothing,
			}),
		).toThrow(
			'vague declares a write of board under --fix with no mode: replaces, appends or removes',
		);
	});
});
