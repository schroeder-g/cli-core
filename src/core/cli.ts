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
import type { Fallback } from './fallback.ts';
import type { Plan } from './plan.ts';
import { commands } from './program.ts';
import type {
	Commands,
	CommandsOptions,
	DefinedProgram,
	ProgramSpec,
	RunProgramOptions,
	Session,
	SessionFactory,
} from './program.ts';
import { STATE } from './run.ts';
import type { ProgramRun, StateFactory } from './run.ts';

/** Where a kit's type holds what it was built over; never a value. */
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

/** No views of a program's own: cli-core's alone. */
type NoViews = Readonly<Record<never, never>>;

/**
 * A program's context, declared once: its config, its records, the
 * state each run holds, and the session that sets up each inner run.
 * `state` is written before `session`, always: written after a session
 * that takes its argument, a `state` that reads its run fails to
 * type-check as `StateFactory<undefined>`, whatever the session reads.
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

/** What a kit's program takes: a spec with no session of its own. */
type KitProgramSpec<P extends KitTypes> = Omit<
	ProgramSpec<P['Context'], P['Config'], P['State']>,
	'commands' | 'session' | typeof STATE
> & {
	readonly commands: readonly Member<P['Context'], P['Record']>[];
};

/**
 * The builders over a kit's context and records, `present`, its config,
 * and the program over them, which carries the kit's session and state.
 */
export interface Kit<P extends KitTypes> extends Omit<
	Commands<P['Context'], P['Config'], P['Views'], P['Record']>,
	'program'
> {
	/** The config's definition, as it was given to `cli`. */
	readonly config: P['ConfigDefinition'];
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

/** Any kit, by what it was built over. */
type AnyKit = { readonly [BUILT_OVER]?: KitTypes };

/** The kit `K` was built over. */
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
	readonly Screen: Screen<Over<K>['Context']>;
	/** A fallback whose lookup's unread reason is `unknown`. */
	readonly Fallback: Fallback<
		Over<K>['Context'],
		unknown,
		Over<K>['State']
	>;
};

/**
 * A program's kit from its context, declared once: the config's type,
 * the records, the state and the context are inferred from `config`,
 * `records`, `state` and what `session`'s context returns, so none is
 * named. A kit with no records types them as `string`, and one with no
 * state as `undefined`. `state` is written before `session`, always: a
 * `session` that takes its argument fixes the state's type as it is
 * read, so a `state` written after it that reads its run fails as
 * `StateFactory<undefined>`, whether or not the session reads its run.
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
}: KitSpec<C, T, R, S, V, D>): Kit<{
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
	return {
		...built,
		config,
		// The builders' program states no run's state: the spec carries
		// the kit's under STATE, and the program it answers runs over it.
		program: spec => {
			const taken = {
				...spec,
				session,
				...(state === undefined ? {} : { [STATE]: state }),
			} as unknown as Parameters<typeof built.program>[0];
			return built.program(taken) as unknown as DefinedProgram<
				C,
				T,
				R,
				S
			>;
		},
	};
}
