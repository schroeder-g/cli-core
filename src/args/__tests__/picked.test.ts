import { describe, expect, test } from 'bun:test';

import { config } from '../../core/__tests__/fixture.ts';
import { programs } from '../../core/__tests__/programs.ts';
import type { OfferRequest } from '../index.ts';
import {
	candidates,
	drive,
	hermetic,
	open,
	runCaptured,
	screen,
	shown,
} from '../../testing/index.ts';
import type { Step } from '../../testing/index.ts';
import {
	message,
	object,
	pickedArgument,
	resolvedArgument,
	string,
} from '../index.ts';

const ENTER = '\r';

const ESCAPE = '\u001b';

const { leaf, program } = programs(config).over();

const opts = { load: hermetic(config) };

/**
 * `nt show [NAME]`, resolved, and `nt pick [NOTE]`, picked from
 * `notes`.
 */
const nt = (
	notes: (around: OfferRequest) => readonly string[] = () => ['a', 'b'],
) =>
	program({
		name: 'nt',
		commands: [
			leaf({
				name: 'show',
				description: 'Show a note.',
				args: object({
					name: resolvedArgument(string(), {
						metavar: 'NAME',
						description: message`The note.`,
						resolver: async () => ({ word: 'a', completes: false }),
					}),
				}),
				plan: () => ({ steps: [] }),
			}),
			leaf({
				name: 'pick',
				description: 'Pick a note.',
				args: object({
					note: pickedArgument((_, around) => notes(around), {
						metavar: 'NOTE',
						description: message`The note.`,
						noun: 'note',
					}),
				}),
				plan: ({ note }) => ({
					readOnly: true,
					run: ctx => {
						ctx.out(`picked ${note}`);
						return 0;
					},
				}),
			}),
		],
		session: () => ({ context: base => base }),
	});

/** `nt <argv>` on a fake terminal, driven through `steps`. */
const onTerminal = async (
	run: ReturnType<typeof nt>['run'],
	argv: readonly string[],
	steps: readonly Step[],
) => {
	const stdout = screen();
	const driven = await drive(
		open((stdin, stderr) =>
			run(argv, { ...opts, stdin, stdout, stderr }),
		),
		steps,
	);
	return { ...driven, stdout: stdout.text() };
};

describe('a resolved argument', () => {
	test('shows in help as optional, saying how it is found when left out', async () => {
		const { code, stdout } = await runCaptured(
			nt().run,
			['show', '--help'],
			opts,
		);
		expect(code).toBe(0);
		expect(stdout).toStartWith('Usage: nt show ');
		expect(stdout.split('\n')[0]).toEndWith(' [NAME]');
		expect(stdout).toMatch(
			/\n {2}NAME +The note\. \[resolved when left out\]\n/,
		);
	});
});

describe('a picked argument', () => {
	test('shows in help as picked on a terminal', async () => {
		const { stdout } = await runCaptured(
			nt().run,
			['pick', '--help'],
			opts,
		);
		expect(stdout.split('\n')[0]).toEndWith(' [NOTE]');
		expect(stdout).toMatch(
			/\n {2}NOTE +The note\. \[picked, on a terminal\]\n/,
		);
	});

	test('typed, takes the word as it is', async () => {
		const ran = await runCaptured(nt().run, ['pick', 'c'], opts);
		expect(ran).toEqual({ code: 0, stdout: 'picked c\n', stderr: '' });
	});

	test('left out off a terminal, refuses naming the words, exit 2', async () => {
		expect(await runCaptured(nt().run, ['pick'], opts)).toEqual({
			code: 2,
			stdout: '',
			stderr: 'error: which note: a, b\n',
		});
	});

	test('left out on a terminal, runs the word picked, its query and enter in one read, after the completed line', async () => {
		const {
			result,
			screen: drawn,
			stdout,
		} = await onTerminal(
			nt().run,
			['pick'],
			[shown('which note', `b${ENTER}`)],
		);
		expect(result).toBe(0);
		expect(stdout).toBe('picked b\n');
		expect(drawn).toEndWith('→ nt pick b\n');
	});

	test('left out under --dry-run on a terminal, is picked before the leaf plans', async () => {
		const {
			result,
			screen: drawn,
			stdout,
		} = await onTerminal(
			nt().run,
			['pick', '--dry-run'],
			[shown('which note', `a${ENTER}`)],
		);
		expect(result).toBe(0);
		expect(stdout).toBe('picked a\n');
		expect(drawn).toEndWith('→ nt pick --dry-run a\n');
	});

	test('left out on a terminal and cancelled, runs nothing and prints nothing, exit 0', async () => {
		const {
			result,
			screen: drawn,
			stdout,
		} = await onTerminal(
			nt().run,
			['pick'],
			[shown('which note', ESCAPE)],
		);
		expect(result).toBe(0);
		expect(stdout).toBe('');
		expect(drawn).not.toContain('→ nt');
	});

	test('reads one source for TAB and for the picker, which asks it with no deadline, its signal aborted once the pick ends', async () => {
		const asked: OfferRequest[] = [];
		const counted = nt(around => {
			asked.push(around);
			return ['a', 'b'];
		});
		const tab = await runCaptured(
			counted.run,
			['completion', 'zsh', 'pick', ''],
			opts,
		);
		expect(candidates(tab.stdout).map(({ name }) => name)).toEqual(
			expect.arrayContaining(['a', 'b']),
		);
		expect(asked).toHaveLength(1);
		await onTerminal(
			counted.run,
			['pick'],
			[shown('which note', ENTER)],
		);
		expect(asked).toHaveLength(2);
		const [byTab, byPicker] = asked;
		expect(Number.isFinite(byTab?.deadline)).toBe(true);
		expect(byPicker?.deadline).toBe(Number.POSITIVE_INFINITY);
		expect(byPicker?.prefix).toBe('');
		expect(byPicker?.signal.aborted).toBe(true);
	});
});
