import { closeSync } from 'node:fs';

import { signalExit } from '../core/exit.ts';
import type { Environment } from '../core/xdg.ts';
import type { Run } from './program.ts';

export interface SpawnedRunOptions {
	/** The directory it runs in, the process's unless given. */
	readonly cwd?: string;
	/** Its whole environment, the process's unless given. */
	readonly env?: Environment;
	/** What it reads on stdin before the input ends; nothing unless given. */
	readonly stdin?: string;
}

const HELD = 3;

const UNSUPPORTED_STDIO = 'ERR_INVALID_ARG_TYPE';

const isUnsupportedStdio = (error: unknown): boolean =>
	error instanceof Error
	&& 'code' in error
	&& error.code === UNSUPPORTED_STDIO;

function spawnHolding(
	argv: readonly string[],
	{ cwd, env, stdin = '' }: SpawnedRunOptions,
) {
	const spawnWith = (held: 'socket-fd' | 'pipe') =>
		Bun.spawn([...argv], {
			cwd,
			env,
			stdio: [new Blob([stdin]), 'pipe', 'pipe', held],
		});

	try {
		return { proc: spawnWith('socket-fd'), owned: true };
	} catch (error) {
		// Bun 1.3 knows no socket-fd, and itself closes a pipe it opened
		// past stderr once it collects the process.
		if (!isUnsupportedStdio(error)) throw error;
		return { proc: spawnWith('pipe'), owned: false };
	}
}

/**
 * One run of `argv` as its own process, streams captured, answered once
 * every process it started has ended, each holding the run's fd 3; one
 * a Bun program spawns lacks it, so is waited out by its pipes alone.
 */
export async function runSpawned(
	argv: readonly string[],
	options: SpawnedRunOptions = {},
): Promise<Run> {
	const { proc, owned } = spawnHolding(argv, options);
	const held = proc.stdio[HELD] as number;
	const [exited, stdout, stderr] = await Promise.all([
		proc.exited,
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
		Bun.file(held).stream().pipeTo(new WritableStream()),
	]);
	if (owned) closeSync(held);
	// Read after the descriptor drains, so that Bun 1.3 cannot collect
	// the process and close the descriptor under the read.
	const signal = proc.signalCode;
	const code = typeof signal === 'string' ? signalExit(signal) : exited;
	return { code, stdout, stderr };
}
