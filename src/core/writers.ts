import type { Context } from './command.ts';
import { lineWriter } from './streams.ts';
import type { OutputStream, OutputStreams } from './streams.ts';
import type { Environment } from './xdg.ts';

/**
 * Whether `stream` takes colour: a terminal, and `NO_COLOR` unset or
 * empty.
 */
export const painted = (stream: OutputStream, env: Environment) =>
	stream.isTTY === true && (env.NO_COLOR ?? '') === '';

/**
 * A context's line writers and colours, over the run's streams and env;
 * each writer calls `before` first.
 */
export const writersOver = (
	{ stdout, stderr }: OutputStreams,
	env: Environment,
	before: () => void = () => {},
): Pick<Context, 'out' | 'err' | 'colour'> => ({
	out: line => {
		before();
		lineWriter(stdout)(line);
	},
	err: line => {
		before();
		lineWriter(stderr)(line);
	},
	colour: { out: painted(stdout, env), err: painted(stderr, env) },
});
