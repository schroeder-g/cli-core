import type { InputStream } from './streams.ts';

/**
 * Everything `stdin` holds, read to its end and decoded as UTF-8; the
 * process's own stdin through Bun's reader.
 */
export async function stdinText(stdin: InputStream): Promise<string> {
	// Bun's process.stdin over a regular file (a `< file` redirect, and
	// on Linux a spawn's Blob, handed over as a memfd) yields nothing
	// once a tick has passed since it was made, and a run makes it when
	// it starts.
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
