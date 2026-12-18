import type { Context } from './command.ts';
import { lineWriter } from './streams.ts';
import type { OutputStream, OutputStreams } from './streams.ts';
import type { Environment } from './xdg.ts';

/** An empty `NO_COLOR` counts as unset, as no-color.org specifies. */
export const painted = (stream: OutputStream, env: Environment) =>
	stream.isTTY === true && (env.NO_COLOR ?? '') === '';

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
