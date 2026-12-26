import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { LogFollower } from '../../process/follower.ts';
import { drive, open } from '../../testing/index.ts';
import type { Step } from '../../testing/index.ts';
import type { Rule } from '../paint.ts';
import { logViewer, presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

const TITLE = 'scrolled logs';

const LINES = 10_000;

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'cli-core-log-scroll-'));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

/** The last frame on `now`, the screen so far. */
const lastFrame = (now: string): string =>
	now.slice(now.lastIndexOf(TITLE));

/** The log lines `frame` shows, each by its text. */
const linesIn = (frame: string): string[] =>
	frame.match(/line \d+$/gm) ?? [];

/**
 * Once the last frame's foot matches `foot` and its stream holds the
 * lines that foot counts, so no frame drawn before the stream was
 * measured is taken for the screen at rest.
 */
const resting = (foot: RegExp, key: string, act: () => void): Step => ({
	label: `a frame at rest showing ${foot}`,
	until: now => {
		const frame = lastFrame(now);
		const [, from, to] = foot.exec(frame) ?? [];
		return (
			from !== undefined
			&& linesIn(frame).length === Number(to) - Number(from) + 1
		);
	},
	key,
	act,
});

test('a log scroll renders only what entered', async () => {
	const file = join(dir, 'api.log');
	writeFileSync(
		file,
		Array.from({ length: LINES }, (_, at) => `line ${at}\n`).join(''),
	);
	const logs = new LogFollower(() => [{ name: 'api', file }], {
		keep: LINES,
	});
	logs.read();
	/** The text of each line drawn, once a time its component renders. */
	let rendered: string[] = [];
	// A line's style is read when the line renders and at no other time,
	// so a style that counts its readings counts the renders.
	const counting: Rule = {
		pattern: /^.*$/,
		style: match => ({
			get bold() {
				rendered.push(match[0]);
				return false;
			},
		}),
	};
	let shownBefore: string[] = [];
	let shownAfter: string[] = [];
	const opened = open((input, out) =>
		presentView({
			io: { stdin: input, stdout: out, stderr: out },
			refusal: 'the logs need a terminal',
			view: logViewer,
			props: (exit: Exit<'back'>) => ({
				logs,
				title: TITLE,
				onBack: () => exit.done('back'),
				rules: [counting],
			}),
		}),
	);

	const shownNow = (): string[] =>
		linesIn(lastFrame(stripVTControlCharacters(opened.out.text())));

	const driven = await drive(opened, [
		resting(/showing (\d+)-(10000) of 10000 · following/, 'k', () => {
			shownBefore = shownNow();
			rendered = [];
		}),
		resting(
			/showing (\d+)-(9999) of 10000(?! · following)/,
			'q',
			() => {
				shownAfter = shownNow();
			},
		),
	]);
	expect(driven.result).toBe('back');
	expect(logs.snapshot().visible).toHaveLength(LINES);
	expect(shownBefore.length).toBeGreaterThan(1);
	const entered = shownAfter.filter(
		line => !shownBefore.includes(line),
	);
	expect(entered).toHaveLength(1);
	expect(rendered).toEqual(expect.arrayContaining(entered));
	expect(
		rendered.filter(line => shownBefore.includes(line)).length,
	).toBeLessThanOrEqual(1);
});
