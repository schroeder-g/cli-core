import type { LogLevel } from '@logtape/logtape';

import type { Reentered, Running } from './running.ts';
import { tolerance } from './tolerance.ts';
import type { RunProgramOptions } from '../spec.ts';
import { configFromArgv } from '../argv.ts';
import type { Context, Invocation } from '../command.ts';
import type { LoadedConfig } from '../config.ts';
import type { Environment } from '../xdg.ts';

/** What the globals ask of a leaf's run, as its context carries it. */
export type Asked = Pick<Context, 'dryRun' | 'json' | 'yes'>;

const NOTHING_ASKED: Asked = { dryRun: false, json: false, yes: false };

// The first pass hands the context what it parsed, or a partial value
// when it stopped short; only `--config` is read from it.
const configPath = (parsed: unknown): string | undefined => {
	const path = (parsed as { config?: unknown } | null | undefined)
		?.config;
	return typeof path === 'string' ? path : undefined;
};

/**
 * What a run builds its context from: the config it loads, once for the
 * flags and the session alike, its session and root, and the context.
 */
export function contexts<C extends Context, T, S>(
	{ spec, config, run }: Running<C, T, S>,
	opts: RunProgramOptions<C, T, S>,
	reentered: Reentered<C> | undefined,
	{
		env,
		cwd,
		invocation,
		writers,
		prompts,
		level,
	}: {
		readonly env: Environment;
		readonly cwd: string;
		readonly invocation: Invocation;
		readonly writers: Pick<Context, 'out' | 'err' | 'colour'>;
		readonly prompts: { prompt(question: string): Promise<string> };
		/** The level the run logs at as each context is built. */
		readonly level: () => LogLevel;
	},
) {
	const { stdin, stdout, stderr } = run;
	// One load serves the configured flags and the session, so neither
	// can read a config the other did not.
	let current = config.defaults;
	// The file the spec's config reads, named before any load and
	// whether or not a load reads it.
	let configFile = config.fileOf(undefined, env);
	let tolerant = false;
	const past = tolerance(config, env, cwd, () => tolerant);

	const loadConfig = (parsed: unknown): LoadedConfig<T> => {
		const path = configPath(parsed);
		configFile = config.fileOf(path, env);
		const loaded = past.load(
			() => opts.load?.(path) ?? config.load(path, env),
		);
		current = loaded.value;
		return loaded;
	};

	const session =
		reentered?.session
		?? (opts.session ?? spec.session)({ config: () => current, run });

	let located = opts.root;

	const root =
		reentered?.root
		?? (() => {
			located ??= past.locate(() => (spec.root ?? (from => from))(cwd));
			return located;
		});

	/** The run's context, once the config is loaded. */
	const contextOf = ({ dryRun, json, yes }: Asked = NOTHING_ASKED): C =>
		session.context({
			root: root(),
			cwd,
			env,
			dryRun,
			json,
			yes,
			level: level(),
			configFile,
			stdin,
			stdout,
			stderr,
			...writers,
			invocation,
			// The question is the run's output, past the writers.
			prompt: question => {
				invocation.flush();
				return prompts.prompt(question);
			},
			...past.context(),
		});

	return {
		loadConfig,
		session,
		root,
		contextOf,
		/** The context over the config `argv` names, read lexically. */
		lexical: (argv: readonly string[]) => {
			loadConfig({ config: configFromArgv(argv) });
			return contextOf();
		},
		tolerate: (yes: boolean) => {
			tolerant = yes;
		},
	};
}
