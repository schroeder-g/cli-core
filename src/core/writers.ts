import type { Context } from './command.ts';
import { lineWriter } from './streams.ts';
import type { OutputStream, OutputStreams } from './streams.ts';
import type { Environment } from './xdg.ts';

/**
 * Whether `stream` takes colour: a terminal, and `NO_COLOR` unset or
 * empty.
 */
const painted = (stream: OutputStream, env: Environment) =>
	stream.isTTY === true && !env.NO_COLOR;

/** A context's line writers and colours, over the run's streams and env. */
export const writersOver = (
	{ stdout, stderr }: OutputStreams,
	env: Environment,
): Pick<Context, 'out' | 'err' | 'colour'> => ({
	out: lineWriter(stdout),
	err: lineWriter(stderr),
	colour: { out: painted(stdout, env), err: painted(stderr, env) },
});
