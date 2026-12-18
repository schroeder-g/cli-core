import { resolve } from 'node:path';

import type { Context } from '../core/command.ts';
import type { Config, LoadedConfig } from '../core/config.ts';
import { shellLine } from '../core/plan.ts';
import { invocationOf } from '../core/resolve.ts';
import { programRun } from '../core/run.ts';
import type { StateFactory } from '../core/run.ts';
import type { SessionFactory } from '../core/spec.ts';
import { writersOver } from '../core/writers.ts';
import { hermetic } from './program.ts';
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

/** What a kit's context is built from: its config, session and state. */
export interface KitSession<C extends Context, T, S> {
	readonly config: Pick<Config<T>, 'load'>;
	readonly session: SessionFactory<C, T, S>;
	readonly state?: StateFactory<S>;
}

/**
 * The context `kit`'s session builds over `testContext(root, options)`,
 * as a leaf of its program gets it: the session is handed a run over
 * the base's streams, env and directory, whose state the kit's factory
 * builds on its first read and nothing disposes, and the config the
 * kit's definition loads hermetically, over the base's env alone, on
 * the first read.
 */
export function kitContext<C extends Context, T, S>(
	kit: KitSession<C, T, S>,
	root: string,
	options: TestContextOptions = {},
): C {
	const base = testContext(root, options);
	const { stdin: input, stdout, stderr, env, cwd } = base;
	let loaded: LoadedConfig<T> | undefined;

	const config = () => {
		loaded ??= hermetic(kit.config, env)(undefined);
		return loaded.value;
	};

	const run = programRun(
		{ stdin: input, stdout, stderr, env, cwd },
		kit.state,
	);
	return kit.session({ config, run }).context(base);
}
