import { asksCompletion } from './surroundings.ts';

/** Ends `stream`, resolving once what was written to it has drained. */
const drained = (stream: NodeJS.WriteStream): Promise<void> =>
	new Promise(resolve => {
		stream.end(resolve);
	});

/** What `runMain` hands the program beside its arguments. */
export interface MainRun {
	/** The process's start, `performance.timeOrigin`, ms since the epoch. */
	readonly startedAt: number;
}

/**
 * Runs `program` as the process's entry over `argv`, by default the
 * arguments after the script's; its code becomes the process's. A
 * reader that closes early, `prog | head`, ends the process with 0, and
 * a completion request ends it once its output has drained.
 *
 * @public
 */
export async function runMain(
	program: (argv: readonly string[], main: MainRun) => Promise<number>,
	argv: readonly string[] = process.argv.slice(2),
): Promise<void> {
	for (const stream of [process.stdout, process.stderr])
		stream.on('error', (error: NodeJS.ErrnoException) => {
			// A write to a socket stdout whose reader closed fails with
			// EPIPE, or with ENOTCONN on macOS Bun 1.3.
			if (error.code === 'EPIPE' || error.code === 'ENOTCONN')
				process.exit(0);
			throw error;
		});
	// exitCode, not exit(): Bun exits once the queued writes have drained.
	process.exitCode = await program(argv, {
		startedAt: performance.timeOrigin,
	});
	if (!asksCompletion(argv)) return;
	// A source that ignored its abort signal can hold the event loop
	// open past the answer.
	await Promise.all([drained(process.stdout), drained(process.stderr)]);
	process.exit();
}
