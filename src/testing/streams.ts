import { PassThrough, Writable } from 'node:stream';

import type { InputStream, OutputStream } from '../core/streams.ts';

export interface Captured extends OutputStream {
	readonly text: () => string;
}

/** An output stream that keeps what was written, off a terminal. */
export function capture(): Captured {
	let text = '';
	const stream = new Writable({
		write(chunk: Buffer | string, _encoding, callback) {
			text += chunk.toString();
			callback();
		},
	});
	return Object.assign(stream, { isTTY: false, text: () => text });
}

/** A stdin that claims to be a terminal and takes raw mode. */
export const terminal = (): InputStream & PassThrough =>
	Object.assign(new PassThrough(), {
		isTTY: true,
		setRawMode() {},
		ref() {},
		unref() {},
	});

/** A terminal's size, in cells. */
export interface TerminalSize {
	readonly columns: number;
	readonly rows: number;
}

/** A fake terminal's output, whose window can be resized. */
export interface TerminalOutput extends Captured, TerminalSize {
	/** Takes the size given over the one it has, then emits `resize`. */
	resize(size: Partial<TerminalSize>): void;
}

/**
 * An output that claims to be a terminal, so Ink draws every frame;
 * 80 by 24 unless sized.
 */
export function screen({
	columns = 80,
	rows = 24,
}: Partial<TerminalSize> = {}): TerminalOutput {
	const out = Object.assign(capture(), {
		isTTY: true,
		columns,
		rows,
		resize(size: Partial<TerminalSize>) {
			Object.assign(out, size);
			out.emit('resize');
		},
	});
	return out;
}

/** A stdin holding `lines`, then ended. */
export function stdin(opts: {
	readonly tty: boolean;
	readonly lines?: readonly string[];
}): InputStream {
	const stream = new PassThrough();
	for (const line of opts.lines ?? []) stream.write(`${line}\n`);
	stream.end();
	return Object.assign(stream, { isTTY: opts.tty });
}
