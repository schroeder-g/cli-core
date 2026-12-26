import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { LogFollower } from '../../process/follower.ts';
import { drive, open } from '../../testing/index.ts';
import type { Step } from '../../testing/index.ts';
import { logViewer, presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

const TITLE = 'scrolled logs';

const LINES = 10_000;

/** What one scroll of the screen rendered again. */
interface Scrolled {
	/** The lines shown before the scroll, each by its text. */
	readonly shownBefore: readonly string[];
	/** The lines shown after it. */
	readonly shownAfter: readonly string[];
	/** The text of each line whose component rendered, once a render. */
	readonly lines: readonly string[];
	/** How often the name strip asked whether a source is hidden. */
	readonly strip: number;
}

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

/**
 * Opens the log screen over `LINES` lines, scrolls it back one line and
 * answers what rendered between the two frames at rest.
 */
async function scrolled(): Promise<Scrolled> {
	const file = join(dir, 'api.log');
	writeFileSync(
		file,
		Array.from({ length: LINES }, (_, at) => `line ${at}\n`).join(''),
	);
	const logs = new LogFollower(() => [{ name: 'api', file }], {
		keep: LINES,
	});
	logs.read();
	const { visible, hidden } = logs.snapshot();
	let lines: string[] = [];
	// The line component reads its line's text in its own body on every
	// render, and nothing under it does, so a text that counts its
	// readings counts that component's renders. The line object is the
	// same one across renders, so no prop diff reads it a second time.
	for (const line of visible) {
		const { text } = line;
		Object.defineProperty(line, 'text', {
			get: () => {
				lines.push(text);
				return text;
			},
		});
	}
	let strip = 0;
	// The name strip asks this of each name when it renders, and the
	// screen asks it nowhere else.
	Object.defineProperty(hidden, 'has', {
		value: () => {
			strip++;
			return false;
		},
	});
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
			}),
		}),
	);

	const shownNow = (): string[] =>
		linesIn(lastFrame(stripVTControlCharacters(opened.out.text())));

	const driven = await drive(opened, [
		resting(
			new RegExp(`showing (\\d+)-(${LINES}) of ${LINES} · following`),
			'k',
			() => {
				shownBefore = shownNow();
				lines = [];
				strip = 0;
			},
		),
		resting(
			new RegExp(
				`showing (\\d+)-(${LINES - 1}) of ${LINES}(?! · following)`,
			),
			'q',
			() => {
				shownAfter = shownNow();
			},
		),
	]);
	expect(driven.result).toBe('back');
	expect(logs.snapshot().visible).toHaveLength(LINES);
	return { shownBefore, shownAfter, lines, strip };
}

test('a log scroll renders only what entered', async () => {
	const { shownBefore, shownAfter, lines } = await scrolled();
	expect(shownBefore.length).toBeGreaterThan(1);
	const entered = shownAfter.filter(
		line => !shownBefore.includes(line),
	);
	expect(entered).toHaveLength(1);
	expect(lines).toEqual(expect.arrayContaining(entered));
	expect(
		lines.filter(line => shownBefore.includes(line)).length,
	).toBeLessThanOrEqual(1);
});

test('a log scroll leaves the name strip as it was', async () => {
	const { shownBefore, shownAfter, strip } = await scrolled();
	expect(shownAfter).not.toEqual(shownBefore);
	expect(strip).toBe(0);
});
