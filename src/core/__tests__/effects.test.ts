import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { message } from '@optique/core/message';
import { flag } from '@optique/core/primitives';

import { copyOf } from '../../args/copy.ts';
import { hermetic, runCaptured } from '../../testing/index.ts';
import { nameOf } from '../command.ts';
import type { Context } from '../command.ts';
import { effectsOf } from '../effects.ts';
import type { Effects, Write } from '../effects.ts';
import { commands } from '../program.ts';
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

const RECORDS = ['spec', 'task', 'handoff', 'board'] as const;

const { leaf, group, program, writing, replaces, appends, removes } =
	commands(config, { records: RECORDS }).over<Context>();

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
		const typed = commands(config).over<Context, Kept>();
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
		const unnamed = commands(config)
			.over()
			.leaf({
				name: 'unnamed',
				description: 'Built over any record.',
				effects: { reads: ['ledger'] },
				plan: nothing,
			});
		const fewer = commands(config)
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
