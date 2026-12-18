import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { or } from '@optique/core/constructs';

import { builders } from '../core/tree/builders.ts';
import type { CommandParser, Context } from '../core/command.ts';
import type {
	Config,
	Environment,
	LoadedConfig,
} from '../core/config.ts';
import { REFUSED } from '../core/exit.ts';
import { withGlobals } from '../core/tree/globals.ts';
import type { Program } from '../core/spec.ts';
import { OFF_TERMINAL, terminalStreams } from './streams.ts';
import type { StreamName } from './streams.ts';

// A home no file is ever written under, so a hermetic load finds no
// default config file.
const NO_HOME = join(tmpdir(), 'cli-core-no-home');

export interface Run {
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
}

/**
 * A fixture tree: the leaves beside an `other` leaf, so the root is a
 * group as a real program's is.
 */
export function fixtureTree<C extends Context>(
	first: CommandParser<C>,
	...rest: readonly CommandParser<C>[]
): Program<C> {
	const { leaf } = builders<C>();
	return withGlobals<C>(
		or(
			first,
			...rest,
			leaf({
				name: 'other',
				description: 'Other.',
				plan: () => ({ steps: [] }),
			}),
		),
	);
}

/** How a captured run's streams present themselves. */
export interface CapturedRunOptions {
	/** Whether stdin, stdout and stderr claim a terminal; none by default. */
	readonly tty?: boolean;
	/**
	 * The streams off the terminal under `tty`, as `terminalStreams`
	 * pipes them.
	 */
	readonly piped?: readonly StreamName[];
}

/** A captured run under way: its streams as written so far, and its end. */
export interface StartedRun {
	readonly stdout: () => string;
	readonly stderr: () => string;
	readonly done: Promise<Run>;
}

/**
 * One run, its streams captured, over `opts`, read while it runs: for
 * a leaf that runs until a signal ends it.
 */
export function startCaptured<O extends object>(
	run: (argv: readonly string[], opts?: O) => Promise<number>,
	argv: readonly string[],
	opts: NoInfer<O>,
	{ tty = false, piped }: CapturedRunOptions = {},
): StartedRun {
	const { stdin, stdout, stderr } = terminalStreams({
		piped: tty ? piped : OFF_TERMINAL,
	});
	const done = run(argv, { stdin, stdout, stderr, ...opts }).then(
		code => ({
			code,
			stdout: stdout.text(),
			stderr: stderr.text(),
		}),
	);
	return {
		stdout: () => stdout.text(),
		stderr: () => stderr.text(),
		done,
	};
}

/**
 * One run, off a terminal unless `tty` is set, its streams captured,
 * over `opts`.
 */
export const runCaptured = <O extends object>(
	run: (argv: readonly string[], opts?: O) => Promise<number>,
	argv: readonly string[],
	opts: NoInfer<O>,
	capturing?: CapturedRunOptions,
): Promise<Run> => startCaptured(run, argv, opts, capturing).done;

/**
 * The run a usage error under `words` prints: nothing on stdout, and on
 * stderr the usage atop the words' help page, then `Error: ` and
 * `message`, then each of `lines`, the `Try:` and `Find a command:`
 * lines a refusal prints after it; exit 2.
 */
export async function usageError<O extends object>(
	run: (argv: readonly string[], opts?: O) => Promise<number>,
	words: readonly string[],
	message: string,
	opts: NoInfer<O>,
	lines: readonly string[] = [],
): Promise<Run> {
	const help = await runCaptured(run, [...words, '--help'], opts);
	const page = help.stdout.split('\n');
	const from = page.findIndex(line => line.startsWith('Usage: '));
	if (help.code !== 0 || from < 0)
		throw new Error(
			`${[...words, '--help'].join(' ')} printed no usage: ${help.stderr}`,
		);
	const to = page.indexOf('', from);
	const usage = page.slice(from, to < 0 ? undefined : to).join('\n');
	return {
		code: REFUSED,
		stdout: '',
		stderr: [usage, `Error: ${message}`, ...lines, ''].join('\n'),
	};
}

/**
 * What `<words> --help` prints to stdout, run in this process over
 * `opts`, off a terminal; a help that exits non-zero throws, naming the
 * words, the code and what it wrote to stderr.
 */
export async function printedHelp<O extends object>(
	run: (argv: readonly string[], opts?: O) => Promise<number>,
	words: readonly string[],
	opts: NoInfer<O>,
): Promise<string> {
	const asked = [...words, '--help'];
	const { code, stdout, stderr } = await runCaptured(run, asked, opts);
	if (code !== 0)
		throw new Error(`${asked.join(' ')} exited ${code}: ${stderr}`);
	return stdout;
}

/** One word a completion offers, and what it says of it. */
export interface Candidate {
	readonly name: string;
	readonly description: string;
}

/**
 * The candidates a program's `completion zsh` output offers, in order:
 * each line's name and description, as zsh's script reads them.
 */
export const candidates = (stdout: string): Candidate[] =>
	stdout
		.split('\n')
		.filter(line => line !== '')
		.map(line => {
			const [name = '', description = ''] = line.split('\0');
			return { name, description };
		});

/**
 * The lines a plan print gives one step, from its `$ command` line to
 * the next step's heading.
 */
export function printedStep(stdout: string, command: string): string[] {
	const lines = stdout.split('\n');
	const at = lines.indexOf(`$ ${command}`);
	if (at < 0) return [];
	const end = lines.findIndex(
		(line, i) =>
			i > at && (line.startsWith('# ') || line === 'finally:'),
	);
	return lines.slice(at, end < 0 ? undefined : end);
}

/**
 * A config loader that sees `env` alone, over a home holding no file:
 * no config file of the developer's and no variable of the process's
 * reaches the run, only what `env` and `--config` name.
 */
export const hermetic =
	<T>(config: Pick<Config<T>, 'load'>, env: Environment = {}) =>
	(path: string | undefined): LoadedConfig<T> =>
		config.load(path, { HOME: NO_HOME, ...env });
