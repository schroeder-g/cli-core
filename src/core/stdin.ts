import type { InputStream } from './streams.ts';

/** Everything `stdin` holds, read to its end and decoded as UTF-8. */
export async function stdinText(stdin: InputStream): Promise<string> {
	// Bun's process.stdin over a regular file (`< file`, or a spawn's Blob
	// on Linux) yields nothing a tick after it is made, at the run's start.
	if (stdin === process.stdin) return Bun.stdin.text();
	const decoder = new TextDecoder();
	let read = '';
	for await (const chunk of stdin)
		read +=
			typeof chunk === 'string'
				? chunk
				: decoder.decode(chunk, { stream: true });
	return read + decoder.decode();
}
