import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { hermetic, runCaptured } from '../../testing/index.ts';
import { HERE, owned } from './owned.ts';
import type { Answers } from './owned.ts';
import { config } from './picking.ts';

/** `spec task`'s help page, the page `help spec alpha@T1` reaches. */
const HELP = [
	'Usage: nt spec [SPEC] task [--dry-run] [--config FILE] [(-q/--quiet | [-v/--verbose...])] [TASK] COMMAND [ARG...]',
	'',
	'Read one task.',
	'',
	'Commands:',
	'  show                        Show the task.',
	'',
	'Operand:',
	'  TASK                        The task to read.',
	'',
	'Flags:',
	'  --dry-run                   Print what would run and run nothing.',
	'  --config FILE               The config file, over the default locations.',
	'  -q, --quiet                 Log errors only.',
	'  -v, --verbose               Be more verbose. Can be repeated.',
	'',
	'Find a command: nt help <word>',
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

/** The spec `HERE_SPEC` infers. */
const INFERRED = { [HERE]: 'alpha' };

// A config file a run names through `--config`, which `--full` prints.
const dir = mkdtempSync(join(tmpdir(), 'owned-'));
const configFile = join(dir, 'nt.toml');

writeFileSync(configFile, '');

afterAll(() => rmSync(dir, { recursive: true, force: true }));

/**
 * How a run of the fixture is set up: its answers, its variables, a
 * terminal.
 */
interface Setup {
	readonly answers?: Answers;
	readonly env?: Record<string, string>;
	readonly tty?: boolean;
}

/** One run of the fixture, off a terminal unless `tty`. */
const ran = (
	argv: readonly string[],
	{ answers, env = {}, tty = false }: Setup = {},
) =>
	runCaptured(
		owned(answers).run,
		argv,
		{ load: hermetic(config), env: { NO_COLOR: '1', ...env } },
		{ tty },
	);

/** A run that exits 0 with these lines. */
const done = (stdout: string, stderr = '') => ({
	code: 0,
	stdout,
	stderr,
});

describe('a program keeps its invocation without re-deriving it', () => {
	test('the shorthand is rewritten from the routed view, past a global and a quoting --', async () => {
		expect(await ran(['spec', 'alpha@T1'])).toEqual(
			done('show alpha T1\n', 'reading alpha\n'),
		);
		expect(
			await ran([
				'--config',
				configFile,
				'spec',
				'alpha@T1',
				'show',
				'--full',
			]),
		).toEqual(
			done(`show alpha T1\nconfig ${configFile}\n`, 'reading alpha\n'),
		);
		expect(await ran(['-q', 'spec', '--', 'alpha@T1'])).toEqual(
			done('show alpha T1\n'),
		);
	});

	test('the shorthand is left as typed after a quoted spec', async () => {
		expect(await ran(['--', 'spec', 'alpha@T1'])).toEqual({
			code: 2,
			stdout: '',
			stderr: [
				'Usage: nt spec [--dry-run] [--config FILE] [(-q/--quiet | [-v/--verbose...])] [SPEC] COMMAND [ARG...]',
				'Error: No matching command or argument found.',
				'Find a command: nt help <word>',
				'',
			].join('\n'),
		});
	});

	test('the shorthand opens the task where a screen opens, and under a help lead', async () => {
		expect(await ran(['spec', 'alpha@T1'], { tty: true })).toEqual(
			done('task alpha T1 on a screen\n'),
		);
		expect(
			await ran(['--dry-run', 'spec', 'alpha@T1'], { tty: true }),
		).toEqual(done('show alpha T1\n', 'reading alpha\n'));
		expect(await ran(['help', 'spec', 'alpha@T1'])).toEqual(done(HELP));
	});

	test('the fallback consumes the show that follows, run and completed', async () => {
		expect(await ran(['alpha@T1', 'show'])).toEqual(
			done('show alpha T1\n', 'reading alpha\n'),
		);
		expect(
			await ran(['completion', 'zsh', 'alpha@T1', 'show', '']),
		).toEqual(done(COMPLETED));
	});

	test("the fallback opens the task where its site's screen opens", async () => {
		expect(await ran(['alpha@T1'], { tty: true })).toEqual(
			done('task alpha T1 on a screen\n'),
		);
		expect(await ran(['alpha@T1'])).toEqual(
			done('show alpha T1\n', 'reading alpha\n'),
		);
	});

	test("the spared verb's planner picks its operand and splices it at its at, once", async () => {
		expect(
			await ran(['spec', 'show', 'T1'], {
				answers: { picks: [['beta']] },
			}),
		).toEqual(
			done('show beta T1\n', '→ nt spec beta show T1\nreading beta\n'),
		);
		expect(
			await ran(['spec', 'show', 'T1'], {
				answers: { picks: [['-x']] },
			}),
		).toEqual(
			done('show -x T1\n', '→ nt spec -- -x show T1\nreading -x\n'),
		);
	});

	test('a verb the operand does not spare has it resolved before it plans', async () => {
		expect(
			await ran(['spec', 'task', 'T1'], { env: INFERRED }),
		).toEqual(done('task alpha T1\n', 'spec: alpha, from HERE_SPEC\n'));
	});

	test('the spared verb refuses where nothing is picked', async () => {
		expect(await ran(['spec', 'show', 'T1'])).toEqual({
			code: 2,
			stdout: '',
			stderr: 'error: which spec: none picked\n',
		});
	});

	test('the spared verb splices an inferred spec with no completed line, and announces it', async () => {
		expect(
			await ran(['spec', 'show', 'T1'], { env: INFERRED }),
		).toEqual(
			done(
				'show alpha T1\n',
				'spec: alpha, from HERE_SPEC\nreading alpha\n',
			),
		);
	});

	test("the screen's request prints one line, its pick in it", async () => {
		expect(
			await ran([], {
				answers: { requests: [['spec', 'show']], picks: [['alpha']] },
				tty: true,
			}),
		).toEqual(
			done('show alpha\n', '→ nt spec alpha show\nreading alpha\n'),
		);
	});

	test("the screen's requests share the session, which announces once", async () => {
		expect(
			await ran([], {
				answers: {
					requests: [
						['spec', 'show'],
						['spec', 'show'],
					],
				},
				env: INFERRED,
				tty: true,
			}),
		).toEqual(
			done(
				'show alpha\nshow alpha\n',
				[
					'→ nt spec alpha show',
					'spec: alpha, from HERE_SPEC',
					'reading alpha',
					'→ nt spec alpha show',
					'reading alpha',
					'',
				].join('\n'),
			),
		);
	});

	test("the action's pick goes after every word, its line before the action's first", async () => {
		expect(
			await ran(['spec', 'alpha', 'exec'], {
				answers: { picks: [['T1', 'T2']] },
			}),
		).toEqual(
			done(
				'ran alpha T1 T2\n',
				'→ nt spec alpha exec T1 T2\nstarting alpha\n',
			),
		);
		expect(
			await ran(['spec', 'alpha', 'exec'], {
				answers: { picks: [['-x']] },
			}),
		).toEqual(
			done(
				'ran alpha -x\n',
				'→ nt spec alpha exec -- -x\nstarting alpha\n',
			),
		);
	});

	test("the planner's pick and the action's share one line", async () => {
		expect(
			await ran(['spec', 'exec'], {
				answers: { picks: [['beta'], ['T1', 'T2']] },
			}),
		).toEqual(
			done(
				'ran beta T1 T2\n',
				'→ nt spec beta exec T1 T2\nstarting beta\n',
			),
		);
	});
});
