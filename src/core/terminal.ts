import type { InputStream, Streams } from './streams.ts';

/**
 * Whether `stdin` is a terminal that enters raw mode, as a screen
 * needs.
 */
export const rawModeCapable = (stdin: InputStream): boolean =>
	stdin.isTTY === true
	&& 'setRawMode' in stdin
	&& typeof stdin.setRawMode === 'function';

/**
 * Whether a run may ask its user something: stdin, stdout and stderr
 * are all terminals, so `prog > file` and `x=$(prog)` never wait on a
 * question or paint a screen. A `'screen'` also needs a stdin that
 * enters raw mode.
 */
export const interactive = (
	{ stdin, stdout, stderr }: Streams,
	need: 'answer' | 'screen' = 'answer',
): boolean =>
	stdin.isTTY === true
	&& stdout.isTTY === true
	&& stderr.isTTY === true
	&& (need === 'answer' || rawModeCapable(stdin));
