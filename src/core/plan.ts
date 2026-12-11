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

/**
 * A value the runner resolves at spawn and every printer shows by its
 * `ref`.
 */
export interface Secret {
	readonly ref: string;
	resolve(): Awaitable<string>;
}

/** @public */
export type Arg = string | Secret;

/** @public */
export interface Step {
	readonly title: string;
	/** Absolute, or relative to the checkout root. */
	readonly cwd: string;
	readonly argv: readonly Arg[];
	readonly env?: Readonly<Record<string, Arg>>;
	/**
	 * Variables of the program's environment the step does not inherit;
	 * `env` still sets one it names.
	 */
	readonly unset?: readonly string[];
	/**
	 * `stderr` for a step whose output is not the command's own, so
	 * stdout carries only what the command prints.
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
	 * Where the program runs: absolute, or relative to `root`; the
	 * working directory by default.
	 */
	readonly cwd?: string;
	/**
	 * What a relative `cwd` resolves against, the working directory by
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
 * Steps run in order, `finally` steps run however the run went, and
 * `then` an action run once the plan has succeeded, after its `finally`
 * steps; `--dry-run` prints the steps and then describes it, or runs
 * it when it answers its dry run itself.
 */
export interface Plan<C extends Context = Context> {
	readonly steps: readonly Step[];
	readonly finally?: readonly Step[];
	readonly then?: Action<C>;
}

/** @public */
export const isSecret = (arg: Arg): arg is Secret =>
	typeof arg !== 'string';

/**
 * `char` as a shell's `$'…'` reads it back: a named escape, or each
 * byte of its UTF-8 as `\xNN`, which bash 3.2 reads as well as zsh.
 */
const dollarEscape = (char: string): string =>
	ESCAPES[char]
	?? Array.from(
		UTF8.encode(char),
		byte => `\\x${byte.toString(16).padStart(2, '0')}`,
	).join('');

/**
 * A word as a shell takes it: plain, single-quoted, or in bash's `$'…'`
 * form when it holds a character `visibleText` would write out, so one
 * word always prints on one line and an escape sequence, a bidi
 * override or a zero-width character shows as text. A word that starts
 * with `=` is quoted, since zsh expands it.
 */
export const shellWord = (word: string): string => {
	const quoted = word.replaceAll(/[\\']/g, '\\$&');
	const escaped = escapeHidden(quoted, dollarEscape);
	if (escaped !== quoted) return `$'${escaped}'`;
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

const shownCwd = (root: string, cwd: string): string =>
	relative(root, resolve(root, cwd)) || '.';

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
	if (step.unset?.length)
		lines.push(`  unset: ${step.unset.join(', ')}`);
	if (step.unless) lines.push(`  only if not: ${step.unless.describe}`);
	return lines.join('\n');
}

/**
 * A capture as a dry run prints it, on one line: its directory under
 * `root`, the command, and the variables it carries and those it
 * unsets, as `formatStep` shows them.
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
	if (plan.finally?.length)
		lines.push('finally:', ...stepLines(plan.finally, root));
	return lines;
}
