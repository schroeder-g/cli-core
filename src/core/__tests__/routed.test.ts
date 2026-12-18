import { describe, expect, test } from 'bun:test';

import { argvReader } from '../argv.ts';
import { routedOf, screensOn } from '../routed.ts';
import type { Purpose } from '../routes.ts';
import { taskGroup } from './hooked.ts';

describe('screensOn', () => {
	test('screensOn: a run on a terminal with no --dry-run among its options', () => {
		expect(screensOn('run', [], true)).toBe(true);
		expect(screensOn('run', ['-q', '--json'], true)).toBe(true);
		expect(screensOn('run', [], false)).toBe(false);
		expect(screensOn('run', ['--dry-run'], true)).toBe(false);
		expect(screensOn('run', ['-q', '--dry-run'], false)).toBe(false);
	});

	test('screensOn: no other purpose, on a terminal or off one', () => {
		const others: readonly Purpose[] = [
			'help',
			'complete',
			'builder',
			'describe',
		];
		for (const purpose of others)
			for (const onTerminal of [true, false])
				for (const options of [[], ['--dry-run']])
					expect(screensOn(purpose, options, onTerminal)).toBe(false);
	});
});

describe('routedOf', () => {
	const valued = new Set(['--tag']);

	const over = (
		argv: readonly string[],
		purpose: Purpose = 'run',
		onTerminal = false,
	) =>
		routedOf({
			argv,
			commands: [taskGroup()],
			reader: { read: argvReader(valued), valued },
			builderLeaf: 'i',
			purpose,
			onTerminal,
		});

	test('routedOf: past a help lead, a quoting -- and its word are no option', () => {
		expect(
			over(['-q', 'help', 'task', '--', 'T1', '--dry-run'], 'help'),
		).toEqual({
			purpose: 'help',
			landed: [
				{ word: 'help', at: 1, quoted: false },
				{ word: 'task', at: 2, quoted: false },
				{ word: 'T1', at: 4, quoted: true },
			],
			lead: 1,
			options: ['-q', '--dry-run'],
			screens: false,
		});
	});

	test("routedOf: past the builder's leaf, a valued option's value is an option token", () => {
		expect(
			over(['i', 'task', '--', '-x', '--tag', 'v'], 'builder'),
		).toEqual({
			purpose: 'builder',
			landed: [
				{ word: 'i', at: 0, quoted: false },
				{ word: 'task', at: 1, quoted: false },
				{ word: '-x', at: 3, quoted: true },
			],
			lead: 1,
			options: ['--tag', 'v'],
			screens: false,
		});
	});

	test('routedOf: no lead, and the options end at a -- that quotes no operand', () => {
		expect(
			over(['task', 'T1', 'show', '--', '--late'], 'run', true),
		).toEqual({
			purpose: 'run',
			landed: [
				{ word: 'task', at: 0, quoted: false },
				{ word: 'T1', at: 1, quoted: false },
				{ word: 'show', at: 2, quoted: false },
				{ word: '--late', at: 4, quoted: true },
			],
			lead: 0,
			options: [],
			screens: true,
		});
	});

	test('routedOf: a quoted help leads nothing, and a lone trailing -- lands nothing', () => {
		expect(over(['--', 'help'])).toMatchObject({
			landed: [{ word: 'help', at: 1, quoted: true }],
			lead: 0,
		});
		expect(over(['task', '--'])).toMatchObject({
			landed: [{ word: 'task', at: 0, quoted: false }],
			lead: 0,
			options: [],
		});
	});
});
