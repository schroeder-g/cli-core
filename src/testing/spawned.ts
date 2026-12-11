import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';

import { FAILED, signalExit } from '../core/exit.ts';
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

const textOf = (stream: Readable): Promise<string> =>
	new Promise((resolve, reject) => {
		let text = '';
		stream.setEncoding('utf8');
		stream.on('data', (chunk: string) => {
			text += chunk;
		});
		stream.once('end', () => resolve(text));
		stream.once('error', reject);
	});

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
	{ cwd, env, stdin = '' }: SpawnedRunOptions = {},
): Promise<Run> {
	const [program = '', ...args] = argv;
	const child = spawn(program, args, {
		cwd,
		env,
		stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
	});
	const exited = new Promise<number>(resolve => {
		child.once('exit', (code, signal) =>
			resolve(code ?? (signal === null ? FAILED : signalExit(signal))),
		);
	});
	const failed = new Promise<never>((_resolve, reject) => {
		child.once('error', reject);
	});
	// Bun leaves a child that could not start no streams, and emits its
	// error after.
	const held = child.stdio[3] as Readable | null;
	if (held === null) return failed;
	const released = new Promise<void>(resolve => {
		held.once('close', () => resolve());
		held.resume();
	});
	// A program that ends without reading its input breaks the pipe
	// under the write.
	child.stdin.once('error', () => undefined);
	child.stdin.end(stdin);
	const [code, stdout, stderr] = await Promise.race([
		failed,
		Promise.all([
			exited,
			textOf(child.stdout),
			textOf(child.stderr),
			released,
		]),
	]);
	return { code, stdout, stderr };
}
