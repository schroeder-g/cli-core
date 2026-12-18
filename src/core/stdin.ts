import { Refusal } from './errors.ts';
import type { InputStream } from './streams.ts';

// The stdins a reader has claimed, so a second reader is refused, not read empty.
const claimed = new WeakSet<InputStream>();

/** Everything `stdin` holds, read to its end and decoded as UTF-8. */
export async function stdinText(stdin: InputStream): Promise<string> {
	// Bun's process.stdin over a regular file (`< file`, or a spawn's Blob
	// on Linux) reads empty once a tick has passed since the run's start.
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

/**
 * {@link stdinText} for the first reader of `stdin` in the process; a
 * second reader throws a `Refusal` that names it by `what`.
 */
export async function stdinOnce(
	stdin: InputStream,
	what: string,
): Promise<string> {
	if (claimed.has(stdin))
		throw new Refusal(
			`only one text may read stdin: ${what} is the second`,
		);
	claimed.add(stdin);
	return stdinText(stdin);
}
