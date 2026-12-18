import { PassThrough, Writable } from 'node:stream';

import type {
	InputStream,
	OutputStream,
	Streams,
} from '../core/streams.ts';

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

/** What `stdin` holds, and the terminal it claims to be. */
export interface StdinOptions {
	/** Whether it claims to be a terminal. */
	readonly tty: boolean;
	/** Whether it takes raw mode, as a terminal does; `tty` unless given. */
	readonly raw?: boolean;
	/** Lines it holds, each closed by a newline. */
	readonly lines?: readonly string[];
	/** Text it holds after `lines`, as given: keys a screen reads, say. */
	readonly text?: string;
}

/**
 * A stdin holding `lines`, then `text`, then ended; one that claims to
 * be a terminal takes raw mode unless `raw` is false.
 */
export function stdin({
	tty,
	raw = tty,
	lines = [],
	text = '',
}: StdinOptions): InputStream {
	const stream = new PassThrough();
	for (const line of lines) stream.write(`${line}\n`);
	stream.end(text);
	return Object.assign(
		stream,
		{ isTTY: tty },
		raw ? { setRawMode() {}, ref() {}, unref() {} } : {},
	);
}

/** One of a run's three streams, by name. */
export type StreamName = keyof Streams;

/** Each stream alone off a terminal, in turn. */
export const OFF_TERMINAL: readonly StreamName[] = [
	'stdin',
	'stdout',
	'stderr',
];

/** What `terminalStreams` puts off the terminal, and its screens' size. */
export interface TerminalStreamsOptions {
	/** The streams off a terminal: stdin ended, an output captured. */
	readonly piped?: readonly StreamName[];
	readonly size?: Partial<TerminalSize>;
}

/**
 * The three streams on a terminal a screen can use, `size` in cells,
 * but for those `piped` names; every output keeps what it was written.
 */
export function terminalStreams({
	piped = [],
	size,
}: TerminalStreamsOptions = {}): {
	readonly stdin: InputStream;
	readonly stdout: Captured & Partial<TerminalSize>;
	readonly stderr: Captured & Partial<TerminalSize>;
} {
	const output = (name: StreamName) =>
		piped.includes(name) ? capture() : screen(size);

	return {
		stdin: piped.includes('stdin') ? stdin({ tty: false }) : terminal(),
		stdout: output('stdout'),
		stderr: output('stderr'),
	};
}
