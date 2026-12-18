import { describe, expect, test } from 'bun:test';

import {
	hermetic,
	runCaptured,
	screen,
	terminal,
} from '../../testing/index.ts';
import { owned } from './owned.ts';
import { config } from './picking.ts';

/** `spec show`'s help page, the page `help spec alpha@T1` reaches. */
const HELP = [
	'Usage: nt spec [SPEC] show [--full] [--dry-run] [--config FILE] [(-q/--quiet | [-v/--verbose...])] [TASK]',
	'',
	'Show a spec or a task.',
	'',
	'Flags:',
	'  --full                      Show it whole.',
	'  TASK                        The task to show.',
	'  --dry-run                   Print what would run and run nothing.',
	'  --config FILE               The config file, over the default locations.',
	'  -q, --quiet                 Log errors only.',
	'  -v, --verbose               Be more verbose. Can be repeated.',
	'',
	'Exit codes: 0 done; 1 failed; 2 refused or a usage error; 130 interrupted.',
	'',
].join('\n');

/**
 * What `spec alpha show T1` completes past its words, as zsh reads it:
 * each a word and its description, each closed by a NUL.
 */
const COMPLETED = [
	['--full', 'Show it whole.'],
	['--dry-run', 'Print what would run and run nothing.'],
	['--config', 'The config file, over the default locations.'],
	['--quiet', 'Log errors only.'],
	['--verbose', 'Be more verbose. Can be repeated.'],
	['-h', ''],
	['--help', ''],
]
	.map(([word, description]) => `${word}\0${description}\0\n`)
	.join('');

/** One run of the fixture off a terminal, `answers` its picks. */
const ran = (
	argv: readonly string[],
	answers: readonly (readonly string[])[] = [],
) => runCaptured(owned(answers).run, argv, { load: hermetic(config) });

/** One run of the fixture on a terminal, `answers` its picks. */
async function onTerminal(
	argv: readonly string[],
	answers: readonly (readonly string[])[],
) {
	const stdout = screen();
	const stderr = screen();
	const code = await owned(answers).run(argv, {
		load: hermetic(config),
		stdin: terminal(),
		stdout,
		stderr,
		env: { NO_COLOR: '1' },
	});
	return { code, stdout: stdout.text(), stderr: stderr.text() };
}

describe('a program keeps its invocation without re-deriving it', () => {
	test('the shorthand is rewritten from the routed view, past a global', async () => {
		expect(await ran(['spec', 'alpha@T1'])).toEqual({
			code: 0,
			stdout: 'task alpha T1\n',
			stderr: 'reading alpha\n',
		});
		expect(
			await ran(['-q', 'spec', 'alpha@T1', 'show', '--full']),
		).toEqual({
			code: 0,
			stdout: 'task alpha T1\n',
			stderr: '',
		});
	});

	test('the shorthand is rewritten under a help lead', async () => {
		expect(await ran(['help', 'spec', 'alpha@T1'])).toEqual({
			code: 0,
			stdout: HELP,
			stderr: '',
		});
	});

	test('the fallback consumes the show that follows, run and completed', async () => {
		expect(await ran(['alpha@T1', 'show'])).toEqual({
			code: 0,
			stdout: 'task alpha T1\n',
			stderr: 'reading alpha\n',
		});
		expect(
			await ran(['completion', 'zsh', 'alpha@T1', 'show', '']),
		).toEqual({ code: 0, stdout: COMPLETED, stderr: '' });
	});

	test("the spared verb's planner picks its operand and splices it at its at", async () => {
		expect(await ran(['spec', 'show', 'T1'], [['beta']])).toEqual({
			code: 0,
			stdout: 'task beta T1\n',
			stderr: '→ nt spec beta show T1\nreading beta\n',
		});
	});

	test("the screen's request prints one line, its pick in it", async () => {
		expect(await onTerminal([], [['spec', 'show'], ['alpha']])).toEqual(
			{
				code: 0,
				stdout: 'spec alpha\n',
				stderr: '→ nt spec alpha show\nreading alpha\n',
			},
		);
	});

	test("the action's pick goes after every word, its line before the action's first", async () => {
		expect(
			await ran(['spec', 'alpha', 'exec'], [['T1', 'T2']]),
		).toEqual({
			code: 0,
			stdout: 'ran alpha T1 T2\n',
			stderr: '→ nt spec alpha exec T1 T2\nstarting alpha\n',
		});
	});
});
