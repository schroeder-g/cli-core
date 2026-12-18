import type { Context, Tolerated } from '../command.ts';
import type { Config, LoadedConfig } from '../config.ts';
import { Refusal } from '../errors.ts';
import type { Environment } from '../xdg.ts';

/** `attempt`, or `instead` with the message of the refusal it threw. */
const pastRefusal = <V>(
	attempt: () => V,
	instead: (message: string) => V,
): V => {
	try {
		return attempt();
	} catch (error) {
		if (!(error instanceof Refusal)) throw error;
		return instead(error.message);
	}
};

/**
 * How a tolerant leaf's run goes on past a refusal once `applies`: a
 * refused config falls back to the variables, else the defaults, and a
 * refused root to the working directory.
 */
export function tolerance<T>(
	config: Config<T>,
	env: Environment,
	cwd: string,
	applies: () => boolean,
): {
	readonly context: () => Pick<Context, 'tolerated'>;
	readonly load: (attempt: () => LoadedConfig<T>) => LoadedConfig<T>;
	readonly locate: (attempt: () => string) => string;
} {
	let tolerated: Tolerated = {};

	const fallBack = (message: string): LoadedConfig<T> => {
		const variables = pastRefusal(
			() => config.loadVariables(env),
			// oxlint-disable-next-line unicorn/no-useless-undefined -- no variables is a value here; `() => {}` would type it void
			() => undefined,
		);
		tolerated = {
			...tolerated,
			config: {
				message,
				readInstead: variables === undefined ? 'defaults' : 'variables',
			},
		};
		return (
			variables ?? {
				config: {},
				meta: undefined,
				value: config.defaults,
			}
		);
	};

	return {
		context: () => (applies() ? { tolerated } : {}),
		load: attempt =>
			applies() ? pastRefusal(attempt, fallBack) : attempt(),
		locate: attempt =>
			applies()
				? pastRefusal(attempt, message => {
						tolerated = { ...tolerated, root: message };
						return cwd;
					})
				: attempt(),
	};
}
