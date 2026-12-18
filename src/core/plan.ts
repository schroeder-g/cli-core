import { relative, resolve } from 'node:path';

import type { Action, Awaitable, Context } from './command.ts';
import { escapeHidden } from './text.ts';

const PLAIN_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;

const UTF8 = new TextEncoder();

const ESCAPES: Readonly<Record<string, string>> = {
	'\n': '\\n',
	'\t': '\\t',
	'\r': '\\r',
	'\u001b': '\\e',
};

/** A value resolved at spawn, and printed everywhere as its `ref`. */
export interface Secret {
	readonly ref: string;
	resolve(): Awaitable<string>;
}

/** @public */
export type Arg = string | Secret;

/** @public */
export interface Step {
	readonly title: string;
	/** Absolute, or relative to the run's `root`. */
	readonly cwd: string;
	readonly argv: readonly Arg[];
	readonly env?: Readonly<Record<string, Arg>>;
	/**
	 * Variables of the program's environment the step does not inherit;
	 * `env` still sets one it names.
	 */
	readonly unset?: readonly string[];
	/**
	 * `'stderr'` sends both streams to stderr, for a step whose output is
	 * not the command's own, so stdout carries only what the command
	 * prints.
	 */
	readonly stdout?: 'stderr';
	readonly unless?: {
		readonly describe: string;
		check(): Awaitable<boolean>;
	};
}

/**
 * A read-only run of a program for its output, as `capture` takes it
 * and `formatCapture` prints it.
 *
 * @public
 */
export interface CaptureOptions {
	/**
	 * Where the program runs: absolute, or relative to `root`; `root` by
	 * default.
	 */
	readonly cwd?: string;
	/**
	 * What a relative `cwd` resolves against; the working directory by
	 * default.
	 */
	readonly root?: string;
	readonly env?: Readonly<Record<string, Arg>>;
	/**
	 * Variables of the program's environment the run does not inherit;
	 * `env` still sets one it names.
	 */
	readonly unset?: readonly string[];
	/** Text the program reads on stdin; nothing by default. */
	readonly input?: string;
	/**
	 * How long the program may run before it is ended: SIGTERM, then
	 * SIGKILL a second later; no bound by default.
	 */
	readonly timeoutMs?: number;
}

/**
 * Steps run in order until one fails, `finally` steps however the run
 * went, then `then` once the plan has succeeded. `--dry-run` prints the
 * steps and describes `then`, or runs it when it answers its dry run
 * itself.
 */
export interface Plan<C extends Context = Context> {
	readonly steps: readonly Step[];
	readonly finally?: readonly Step[];
	readonly then?: Action<C>;
}

/** @public */
export const isSecret = (arg: Arg): arg is Secret =>
	typeof arg !== 'string';

// UTF-8 bytes as `\xNN` rather than `\u`: bash 3.2 reads only the
// former inside `$'…'`.
const dollarEscape = (char: string): string =>
	ESCAPES[char]
	?? Array.from(
		UTF8.encode(char),
		byte => `\\x${byte.toString(16).padStart(2, '0')}`,
	).join('');

/**
 * A word as a shell takes it: plain, single-quoted, or `$'…'` when it
 * holds a character a terminal acts on or does not show, so it prints
 * on one line as text. A word starting with `=` is quoted, since zsh
 * expands it.
 */
// oxlint-disable-next-line four7/function-by-body -- public API: its .d.ts declares a const
export const shellWord = (word: string): string => {
	const backslashed = word.replaceAll(/[\\']/g, '\\$&');
	const escaped = escapeHidden(backslashed, dollarEscape);
	if (escaped !== backslashed) return `$'${escaped}'`;
	return PLAIN_WORD.test(word) && !word.startsWith('=')
		? word
		: `'${word.replaceAll("'", "'\\''")}'`;
};

/** `argv` as one shell line, each word quoted as it needs. */
export const shellLine = (argv: readonly string[]): string =>
	argv.map(shellWord).join(' ');

const argWord = (arg: Arg): string =>
	isSecret(arg) ? `<${arg.ref}>` : shellWord(arg);

const envEntry = ([name, value]: [string, Arg]): string =>
	isSecret(value) ? `${name} ← ${value.ref}` : name;

function shownCwd(root: string, cwd: string): string {
	const shown = relative(root, resolve(root, cwd));
	return shown === '' ? '.' : shown;
}

/** The command a step or a capture runs, each secret by its `ref`. */
export const commandLine = (argv: readonly Arg[]): string =>
	argv.map(argWord).join(' ');

/** @public */
export function formatStep(step: Step, root: string): string {
	const cwd = shownCwd(root, step.cwd);
	const lines = [
		`# ${step.title}`,
		`$ ${commandLine(step.argv)}`,
		`  cwd: ${cwd}`,
	];
	const env = Object.entries(step.env ?? {});
	if (env.length > 0)
		lines.push(`  env: ${env.map(envEntry).join(', ')}`);
	const unset = step.unset ?? [];
	if (unset.length > 0) lines.push(`  unset: ${unset.join(', ')}`);
	if (step.unless) lines.push(`  only if not: ${step.unless.describe}`);
	return lines.join('\n');
}

/**
 * A capture as a dry run prints it, on one line: its directory under
 * `root`, the command, and the names of the variables it sets and
 * unsets, each secret with its `ref`.
 *
 * @public
 */
export function formatCapture(
	argv: readonly Arg[],
	{
		cwd = '.',
		root = process.cwd(),
		env = {},
		unset = [],
	}: CaptureOptions = {},
): string {
	const entries = Object.entries(env);
	const vars =
		entries.length === 0
			? ''
			: `  env: ${entries.map(envEntry).join(', ')}`;
	const unsets =
		unset.length === 0 ? '' : `  unset: ${unset.join(', ')}`;
	return `in ${shownCwd(root, cwd)}: ${commandLine(argv)}${vars}${unsets}`;
}

const stepLines = (steps: readonly Step[], root: string): string[] =>
	steps.flatMap(step => formatStep(step, root).split('\n'));

/**
 * The plan as `--dry-run` prints it: each step, then the `finally`
 * steps under their heading.
 */
export function planLines(
	plan: Pick<Plan, 'steps' | 'finally'>,
	root: string,
): string[] {
	const lines = stepLines(plan.steps, root);
	const finallySteps = plan.finally ?? [];
	if (finallySteps.length > 0)
		lines.push('finally:', ...stepLines(finallySteps, root));
	return lines;
}
