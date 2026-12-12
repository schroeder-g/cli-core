import { getAnnotations } from '@optique/core/annotations';
import type { SourceContext } from '@optique/core/context';

import type { InputStream, Streams } from './streams.ts';

const RUN_STREAMS = Symbol('the run’s streams');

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
 * are all terminals, so `prog > file` never waits on a question. A
 * `'screen'` also needs a stdin that enters raw mode.
 */
export const interactive = (
	{ stdin, stdout, stderr }: Streams,
	need: 'answer' | 'screen' = 'answer',
): boolean =>
	stdin.isTTY === true
	&& stdout.isTTY === true
	&& stderr.isTTY === true
	&& (need === 'answer' || rawModeCapable(stdin));

/** Hands a parse the streams of the run it parses for. */
export const streamsContext = (streams: Streams): SourceContext => ({
	id: RUN_STREAMS,
	phase: 'single-pass',
	getAnnotations: () => ({ [RUN_STREAMS]: streams }),
});

/** The streams of the run whose parse holds `state`; none outside a run. */
export const runStreamsIn = (state: unknown): Streams | undefined =>
	getAnnotations(state)?.[RUN_STREAMS] as Streams | undefined;
