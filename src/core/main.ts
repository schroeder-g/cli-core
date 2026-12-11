/**
 * Runs a program as its process's entry: `program` gets `argv`, the
 * arguments after the script's by default, and the code it answers
 * becomes the process's. A reader that closes early, `prog | head`,
 * ends the process quietly with 0.
 *
 * @public
 */
export async function runMain(
	program: (argv: readonly string[]) => Promise<number>,
	argv: readonly string[] = process.argv.slice(2),
): Promise<void> {
	for (const stream of [process.stdout, process.stderr])
		stream.on('error', (error: NodeJS.ErrnoException) => {
			// On macOS a write to a socket whose reader has closed, the
			// stdout Bun's and Node's spawn hand a child, can fail with
			// ENOTCONN rather than EPIPE. Bun 1.3 reports it as ENOTCONN;
			// later Bun reports EPIPE.
			if (error.code === 'EPIPE' || error.code === 'ENOTCONN')
				process.exit(0);
			throw error;
		});
	// exitCode, not exit(): Bun exits once the queued writes have drained.
	process.exitCode = await program(argv);
}
