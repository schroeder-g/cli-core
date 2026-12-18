import type { Views } from '../ui/screen.ts';
import type {
	Action,
	CommandParser,
	Context,
	Member,
	Screen,
} from './command.ts';
import type { Config } from './config.ts';
import type { Effects } from './effects.ts';
import type { Plan } from './plan.ts';
import { defineProgram } from './program.ts';
import { commands } from './commands.ts';
import type { Commands, CommandsOptions, NoViews } from './commands.ts';
import type {
	DefinedProgram,
	ProgramSpec,
	RunProgramOptions,
	Session,
	SessionFactory,
	Fallback,
} from './spec.ts';
import type { ProgramRun, StateFactory } from './run.ts';

/** The key a kit's type records what it was built over under; type-only. */
declare const BUILT_OVER: unique symbol;

/**
 * What a kit is built over: its context, the config's value, its
 * records, its state, its views, and the config's definition as it was
 * given to `cli`.
 */
export interface KitTypes {
	readonly Context: Context;
	readonly Config: unknown;
	readonly Record: string;
	readonly State: unknown;
	readonly Views: Views;
	readonly ConfigDefinition: object;
}

/**
 * A program's context, declared once: its config, its records, the
 * state each run holds, and the session that sets up each inner run.
 * Write `state` before `session`: after a session that takes its
 * argument, a `state` that reads its run fails to type-check as
 * `StateFactory<undefined>`, whatever the session reads.
 */
export interface KitSpec<
	C extends Context,
	T,
	R extends string,
	S,
	V extends Views,
	D extends Config<T> = Config<T>,
> extends CommandsOptions<V, R> {
	/** The config's definition, which `kit.config` answers as given. */
	readonly config: D & Config<T>;
	/**
	 * Builds the state each outer run holds, on its first read; every
	 * inner run shares it, and a disposable one is disposed as the outer
	 * run ends. Written before `session`.
	 */
	readonly state?: StateFactory<S>;
	/**
	 * Sets up each inner run over the config it loaded and the outer run
	 * it serves: the context its leaves plan over, and the sources beside
	 * the config's.
	 */
	readonly session: SessionFactory<C, T, S>;
}

/**
 * A state other than `undefined` requires its factory, so no hook
 * reads a state nothing built.
 */
type Stated<S> = undefined extends S
	? unknown
	: { readonly state: StateFactory<S> };

type KitProgramSpec<P extends KitTypes> = Omit<
	ProgramSpec<P['Context'], P['Config'], P['State']>,
	'commands' | 'session'
> & {
	readonly commands: readonly Member<P['Context'], P['Record']>[];
};

/**
 * The builders over a kit's context and records, `present`, its config,
 * and the program over them, which carries the kit's session and state.
 */
export interface Kit<P extends KitTypes> extends Commands<
	P['Context'],
	P['Config'],
	P['Views'],
	P['Record']
> {
	/** The config's definition, as it was given to `cli`. */
	readonly config: P['ConfigDefinition'];
	/**
	 * The session as it was given to `cli`, which sets up each inner run
	 * of the kit's program: how a test builds the kit's own context.
	 */
	readonly session: SessionFactory<
		P['Context'],
		P['Config'],
		P['State']
	>;
	/** The state's factory as it was given to `cli`; none without one. */
	readonly state?: StateFactory<P['State']>;
	readonly program: (
		spec: KitProgramSpec<P>,
	) => DefinedProgram<
		P['Context'],
		P['Config'],
		P['Record'],
		P['State']
	>;
	readonly [BUILT_OVER]?: P;
}

type AnyKit = { readonly [BUILT_OVER]?: KitTypes };

type Over<K extends AnyKit> = NonNullable<K[typeof BUILT_OVER]>;

/**
 * Every type a kit's commands are written in, by name: its context,
 * config, records and state, and cli-core's generics over them. A type
 * generic over a leaf's own value, `Planner` or `LeafSpec`, is not
 * here: it is written over `Context`, `Planner<V, T['Context']>`.
 */
export type Types<K extends AnyKit> = {
	readonly Context: Over<K>['Context'];
	/**
	 * The config's value, what `session`'s `config()` answers: not
	 * cli-core's `Config`, its definition, which `kit.config` is.
	 */
	readonly Config: Over<K>['Config'];
	readonly Record: Over<K>['Record'];
	readonly State: Over<K>['State'];
	readonly ProgramRun: ProgramRun<Over<K>['State']>;
	readonly Action: Action<Over<K>['Context']>;
	readonly Plan: Plan<Over<K>['Context']>;
	readonly CommandParser: CommandParser<
		Over<K>['Context'],
		Over<K>['Record']
	>;
	readonly Member: Member<Over<K>['Context'], Over<K>['Record']>;
	/**
	 * Effects that key no write by a flag: a leaf that does writes
	 * `Effects<T['Record'], '--fix'>`.
	 */
	readonly Effects: Effects<Over<K>['Record']>;
	readonly Session: Session<Over<K>['Context']>;
	readonly SessionFactory: SessionFactory<
		Over<K>['Context'],
		Over<K>['Config'],
		Over<K>['State']
	>;
	readonly RunProgramOptions: RunProgramOptions<
		Over<K>['Context'],
		Over<K>['Config'],
		Over<K>['State']
	>;
	readonly Screen: Screen<Over<K>['Context'], Over<K>['State']>;
	/** A fallback whose lookup's unread reason is `unknown`. */
	readonly Fallback: Fallback<
		Over<K>['Context'],
		unknown,
		Over<K>['State']
	>;
};

/**
 * A program's kit, its types inferred from `config`, `records`, `state`
 * and what `session`'s `context` returns, so none is named. No records
 * types them as `string`, no state as `undefined`. Write `state` before
 * `session`: a `session` that takes its argument fixes the state's
 * type, so a later `state` that reads its run fails to type-check.
 */
export function cli<
	T,
	const R extends string = string,
	S = undefined,
	C extends Context = Context,
	V extends Views = NoViews,
	D extends Config<T> = Config<T>,
>({
	config,
	records,
	views,
	state,
	session,
}: KitSpec<C, T, R, S, V, D> & Stated<S>): Kit<{
	Context: C;
	Config: T;
	Record: R;
	State: S;
	Views: V;
	ConfigDefinition: D;
}> {
	const built = commands<T, V, R>(config, { views, records }).over<
		C,
		R
	>();
	const held = records ? [...records] : undefined;
	return {
		...built,
		config,
		session,
		state,
		program: spec =>
			defineProgram<C, T, R, S>(
				config,
				{ ...spec, session },
				held,
				state,
			),
	};
}
