import { dirname, join, resolve } from 'node:path';

import { bindConfig, createConfigContext } from '@optique/config';
import type { ConfigContext, ConfigLoadResult } from '@optique/config';
import type { Mode, Parser } from '@optique/core/parser';
import { isPlainObject } from 'es-toolkit/predicate';
import type { z } from 'zod';

import { Refusal } from './errors.ts';
import { readToml } from './files.ts';
import { xdgHome } from './xdg.ts';
import type { Environment } from './xdg.ts';

const CONFIG_FILE = 'config.toml';

/** The variable, past the prefix, that names the config file. */
const CONFIG_VARIABLE = 'CONFIG';

/** What `--config` and the config variable both say they set. */
export const CONFIG_FILE_DESCRIPTION =
	'The config file, over the default locations.';

export type { ConfigContext, ConfigMeta } from '@optique/config';

export { z } from 'zod';

export * from './xdg.ts';

type Table = Record<string, unknown>;

/** Every key path of a table, as its schema spells it. */
type Paths<T> = T extends object
	? {
			[K in keyof T & string]: [K] | [K, ...Paths<NonNullable<T[K]>>];
		}[keyof T & string]
	: never;

/** Where a variable lands in the file's table, and how its text reads. */
export interface Variable<I> {
	readonly path: Paths<I>;
	readonly read: (text: string) => unknown;
	readonly description?: string;
}

/** A variable a program reads, under its full name, prefix included. */
export interface VariableDescription {
	readonly name: string;
	readonly description?: string;
	/**
	 * The file's key it sets, dotted; none for the one naming the file,
	 * unless the program declares it.
	 */
	readonly key?: string;
}

/** Where a flag-backed value may also come from, as help spells it. */
export interface Source {
	/** The file's key, dotted. */
	readonly key: string;
	readonly variable: string;
}

/**
 * What the context's `load` answers: the table for the schema to
 * validate, where it came from, and the config it validates to.
 */
export interface LoadedConfig<T> extends ConfigLoadResult {
	readonly value: T;
}

export interface ConfigSpec<
	T,
	I,
	V extends Readonly<Record<string, Variable<I>>>,
> {
	/** The directory under the config home the file lives in. */
	readonly name: string;
	/** Every variable's name starts with it; `variables` keys the rest. */
	readonly envPrefix: string;
	/** The file's schema; `{}` must validate, to the defaults. */
	readonly schema: z.ZodType<T, I>;
	readonly variables: V;
}

interface Location {
	readonly file: string;
	readonly explicit: boolean;
}

/**
 * A variable's digits as a number; any other text as it is, for the
 * schema's type error to name.
 */
export const numeral = (text: string): unknown =>
	/^\d+$/.test(text) ? Number(text) : text;

export const verbatim = (text: string): unknown => text;

function readTable({ file, explicit }: Location): Table | undefined {
	const loaded = readToml(file);
	if (loaded.ok) return isPlainObject(loaded.value) ? loaded.value : {};
	if (loaded.code === 'ENOENT') {
		if (explicit) throw new Refusal(`config file not found: ${file}`);
		return undefined;
	}
	throw new Refusal(
		loaded.code === undefined
			? `${file}: ${loaded.reason}`
			: `cannot read config ${file}: ${loaded.reason}`,
	);
}

// A key the file set to a non-table stays as it is, so the schema
// reports the file's error instead of the overlay hiding it.
function set(
	table: Table,
	path: readonly string[],
	value: unknown,
): void {
	const [head, ...rest] = path;
	if (head === undefined) return;
	if (rest.length === 0) {
		table[head] = value;
		return;
	}
	const existing = table[head];
	if (existing !== undefined && !isPlainObject(existing)) return;
	const next: Table = isPlainObject(existing) ? { ...existing } : {};
	table[head] = next;
	set(next, rest, value);
}

function describeIssue(
	issue: z.core.$ZodIssue,
	variables: ReadonlyMap<string, string>,
): string {
	const path = issue.path.map(String).join('.');
	const variable = variables.get(path);
	const where = path === '' ? 'the top level' : path;
	const source = variable === undefined ? '' : ` (${variable})`;
	return `  ${where}${source}: ${issue.message}`;
}

/**
 * A program's config: a TOML file, the first of `--config`,
 * `<envPrefix>CONFIG` and `<config home>/<name>/config.toml`, with the
 * `<envPrefix>*` variables laid over it, validated by `schema`.
 */
export function defineConfig<
	T,
	I,
	V extends Readonly<Record<string, Variable<I>>>,
>({
	name,
	envPrefix,
	schema,
	variables,
}: ConfigSpec<T, I, V>): DefinedConfig<T, V> {
	const defaults: T = schema.parse({});

	const fullName = (key: string): string => `${envPrefix}${key}`;

	const context = createConfigContext({ schema });

	function locate(
		path: string | undefined,
		env: Environment,
	): Location {
		// An empty variable names no file, as an empty overlay one sets no key.
		const fromEnv = env[fullName(CONFIG_VARIABLE)];
		const named = path ?? (fromEnv === '' ? undefined : fromEnv);
		return named === undefined
			? {
					file: join(xdgHome('config', env), name, CONFIG_FILE),
					explicit: false,
				}
			: { file: resolve(named), explicit: true };
	}

	/** Lays the variables over a copy of `base`, never mutating it. */
	function overlay(
		base: Table | undefined,
		env: Environment,
	): {
		readonly table: Table;
		readonly written: ReadonlyMap<string, string>;
	} {
		const table: Table = { ...base };
		const written = new Map<string, string>();
		for (const [key, variable] of Object.entries<Variable<I>>(
			variables,
		)) {
			const variableName = fullName(key);
			const text = env[variableName];
			if (text === undefined || text === '') continue;
			const path = variable.path as readonly string[];
			set(table, path, variable.read(text));
			written.set(path.join('.'), variableName);
		}
		return { table, written };
	}

	/**
	 * A table the schema refuses throws a `Refusal` naming `found`'s
	 * file, or the environment when nothing was found, and each failing
	 * key.
	 */
	function validated(
		found: { readonly table: Table; readonly file: string } | undefined,
		env: Environment,
	): LoadedConfig<T> {
		const { table, written } = overlay(found?.table, env);
		const result = schema.safeParse(table);
		if (!result.success) {
			const source = found?.file ?? 'the environment';
			const issues = result.error.issues.map(issue =>
				describeIssue(issue, written),
			);
			throw new Refusal(
				[`invalid config in ${source}:`, ...issues].join('\n'),
			);
		}
		return {
			config: table,
			meta: found
				? { configDir: dirname(found.file), configPath: found.file }
				: undefined,
			value: result.data,
		};
	}

	function load(
		path?: string,
		env: Environment = process.env,
	): LoadedConfig<T> {
		const location = locate(path, env);
		const table = readTable(location);
		return validated(
			table ? { table, file: location.file } : undefined,
			env,
		);
	}

	const loadVariables = (
		env: Environment = process.env,
	): LoadedConfig<T> => validated(undefined, env);

	const fileOf = (
		path?: string,
		env: Environment = process.env,
	): string => locate(path, env).file;

	function sourceOf(key: keyof V & string): Source {
		const variable: Variable<I> = variables[key]!;
		return {
			key: (variable.path as readonly string[]).join('.'),
			variable: fullName(key),
		};
	}

	function configured<M extends Mode, U, S>(
		option: Parser<M, U, S>,
		key: (config: T) => U,
	): Parser<M, U, S> {
		return bindConfig(option, {
			context,
			key,
			default: key(defaults),
		});
	}

	// The file's variable comes first, once. A program that declares it
	// describes it, and its text also sets the declared key.
	const listed: VariableDescription[] = [
		...new Map<string, Omit<VariableDescription, 'name'>>([
			[CONFIG_VARIABLE, { description: CONFIG_FILE_DESCRIPTION }],
			...Object.entries<Variable<I>>(variables).map(
				([key, { description, path }]) =>
					[
						key,
						{
							description:
								key === CONFIG_VARIABLE
									? (description ?? CONFIG_FILE_DESCRIPTION)
									: description,
							key: (path as readonly string[]).join('.'),
						},
					] as const,
			),
		]),
	].map(([name, { description, key }]) => ({
		name: fullName(name),
		...(description === undefined ? {} : { description }),
		...(key === undefined ? {} : { key }),
	}));

	return {
		defaults,
		context,
		variables: listed,
		load,
		loadVariables,
		fileOf,
		sourceOf,
		configured,
	};
}

/** What a program's config gives its runner. */
export interface Config<T> {
	readonly defaults: T;
	readonly context: ConfigContext<T>;
	/** Every variable it reads, the one naming its file first. */
	readonly variables?: readonly VariableDescription[];
	/**
	 * The file `fileOf` names, with the variables of `env` laid over it,
	 * validated. A named file that is absent, a file that cannot be read
	 * or parsed, and a table the schema refuses throw a `Refusal`; an
	 * absent default file loads as `loadVariables` does.
	 */
	readonly load: (path?: string, env?: Environment) => LoadedConfig<T>;
	/**
	 * The variables of `env` laid over the defaults, validated; no file
	 * is read.
	 */
	readonly loadVariables: (env?: Environment) => LoadedConfig<T>;
	/**
	 * The absolute path of the file a load of `path` under `env` reads,
	 * whether or not it exists: `path`, else the file the config's
	 * variable names, else the default location; a relative one resolves
	 * against the process's directory. Every run calls it and names the
	 * answer as the context's `configFile`.
	 */
	readonly fileOf: (path?: string, env?: Environment) => string;
}

/**
 * What `defineConfig` answers: the runner's `Config`, where each
 * variable lands, and the flags that also live in the config.
 */
export interface DefinedConfig<T, V> extends Config<T> {
	readonly variables: readonly VariableDescription[];
	/**
	 * The file a load of `path` under `env` reads, whether or not it
	 * exists: `path`, else the one `<envPrefix>CONFIG` names, else the
	 * default location.
	 */
	readonly fileOf: (path?: string, env?: Environment) => string;
	/** The file's key the variable `key` writes, and its full name. */
	readonly sourceOf: (key: keyof V & string) => Source;
	/**
	 * Binds a flag to the config: the flag's value, else the config's,
	 * its variable already laid over, else the schema's default, which
	 * help shows.
	 */
	readonly configured: <M extends Mode, U, S>(
		option: Parser<M, U, S>,
		key: (config: T) => U,
	) => Parser<M, U, S>;
}
