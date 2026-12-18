import { resolve } from 'node:path';

import type { Context } from '../core/command.ts';
import { shellLine } from '../core/plan.ts';
import { invocationOf } from '../core/resolve.ts';
import { writersOver } from '../core/writers.ts';
import { capture, stdin } from './streams.ts';

/** What a test context holds over its defaults, and the run's words. */
export interface TestContextOptions extends Partial<Context> {
	/** The words the run was typed as; none unless given. */
	readonly words?: readonly string[];
	/** The program's name, as the invocation holds it; `''` unless given. */
	readonly program?: string;
}

/**
 * A base context at `root`, off a terminal, over an empty environment
 * and the `words` of `program`, whose `level` reads `info`, which
 * configures no logging, and whose `configFile` is `config.toml` under
 * `root`, resolved; it expects no prompt, and its line writers and
 * colours follow the streams and env it is given. Its invocation, as a
 * run's, writes `→ <program> <words>` to stderr once a completing
 * splice makes the line due, as the invocation flushes, and its line
 * writers flush it first.
 */
export const testContext = (
	root: string,
	{ words = [], program = '', ...overrides }: TestContextOptions = {},
): Context => {
	const stderr = overrides.stderr ?? capture();
	const invocation =
		overrides.invocation
		?? invocationOf(program, words, said => {
			stderr.write(`→ ${program} ${shellLine(said)}\n`);
		});
	const base = {
		root,
		cwd: root,
		env: {},
		dryRun: false,
		json: false,
		yes: false,
		level: 'info' as const,
		configFile: resolve(root, 'config.toml'),
		stdin: stdin({ tty: false }),
		stdout: capture(),
		prompt: () => Promise.reject(new Error('no prompt expected')),
		...overrides,
		stderr,
		invocation,
	};
	return {
		...writersOver(base, base.env, () => invocation.flush()),
		...base,
	};
};
