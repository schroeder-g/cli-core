import { asksCompletion } from './surroundings.ts';

/** `stream` ended, once what was written to it has drained. */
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
 * Runs a program as its process's entry: `program` gets `argv`, the
 * arguments after the script's by default, and the process's start,
 * and the code it answers becomes the process's. A reader that closes
 * early, `prog | head`, ends the process quietly with 0, and a
 * completion request ends it once its output has drained.
 *
 * @public
 */
export async function runMain(
	program: (argv: readonly string[], main: MainRun) => Promise<number>,
	argv: readonly string[] = process.argv.slice(2),
): Promise<void> {
	for (const stream of [process.stdout, process.stderr])
		stream.on('error', (error: NodeJS.ErrnoException) => {
			// On macOS Bun 1.3 fails a write to a socket stdout whose
			// reader closed with ENOTCONN; later Bun reports EPIPE.
			if (error.code === 'EPIPE' || error.code === 'ENOTCONN')
				process.exit(0);
			throw error;
		});
	// exitCode, not exit(): Bun exits once the queued writes have drained.
	process.exitCode = await program(argv, {
		startedAt: performance.timeOrigin,
	});
	if (!asksCompletion(argv)) return;
	// A source that ignored its signal holds the loop open past the
	// answer, so a completion request ends once its output has drained.
	await Promise.all([drained(process.stdout), drained(process.stderr)]);
	process.exit();
}
