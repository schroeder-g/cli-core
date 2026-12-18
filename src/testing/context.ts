import { resolve } from 'node:path';

import type { Context } from '../core/command.ts';
import { invocationOf } from '../core/resolve.ts';
import { writersOver } from '../core/writers.ts';
import { capture, stdin } from './streams.ts';

/**
 * A base context at `root`, off a terminal, over an empty environment
 * and no words, whose `level` reads `info`, which configures no
 * logging, and whose `configFile` is `config.toml` under `root`,
 * resolved; it expects no prompt, and its line writers and colours
 * follow the streams and env it is given.
 */
export const testContext = (
	root: string,
	overrides: Partial<Context> = {},
): Context => {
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
		stderr: capture(),
		invocation: invocationOf('', [], () => {}),
		prompt: () => Promise.reject(new Error('no prompt expected')),
		...overrides,
	};
	return { ...writersOver(base, base.env), ...base };
};
