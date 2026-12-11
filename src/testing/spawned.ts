import type { Subprocess } from 'bun';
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

interface Holding {
	readonly proc: Subprocess<Blob, 'pipe', 'pipe'>;
	/** Whether the held descriptor is the run's to close. */
	readonly owned: boolean;
}

function spawnHolding(
	argv: readonly string[],
	{ cwd, env, stdin = '' }: SpawnedRunOptions,
): Holding {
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
		if ((error as { code?: unknown }).code !== UNSUPPORTED_STDIO)
			throw error;
		return { proc: spawnWith('pipe'), owned: false };
	}
}

/**
 * One run of `argv` as a process of its own, its streams captured,
 * answered once every process it started has ended, one left running
 * apart from its streams included: each inherits the run's fourth
 * descriptor, and the last to end closes it. A process started by a
 * program that closes its descriptors past stderr as it spawns, as
 * Bun's spawn does, is waited out only while it holds stdout or stderr.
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
