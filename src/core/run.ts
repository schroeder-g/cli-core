import type { Context } from './command.ts';
import { messageOf } from './errors.ts';
import { lineWriter } from './streams.ts';
import type { Streams } from './streams.ts';
import { visibleText } from './text.ts';
import { painted } from './writers.ts';
import type { Environment } from './xdg.ts';

/**
 * One call of a program's `run`: its streams, environment, working
 * directory and colour, as the caller passed them or the process's,
 * and the program's state. Every inner run the call starts shares it.
 */
export interface ProgramRun<S = undefined> extends Streams {
	readonly env: Environment;
	readonly cwd: string;
	/** Whether each output takes colour, as the run's context reports. */
	readonly colour: Context['colour'];
	/**
	 * The program's state, built on its first read and disposed when the
	 * outer run ends. A spread copy of the run holds none.
	 */
	readonly state: S;
}

/**
 * Builds a run's state from the run, which holds no state yet. Called
 * on the state's first read, and again on a later read after a call
 * that threw. Synchronous: a factory returning a promise fails to
 * type-check.
 */
export type StateFactory<S> = (
	run: Omit<ProgramRun, 'state'>,
) => S & { readonly then?: never };

type Stage =
	| { readonly is: 'unbuilt' }
	| { readonly is: 'building' }
	| { readonly is: 'built'; readonly value: unknown };

const UNBUILT: Stage = { is: 'unbuilt' };

const BUILDING: Stage = { is: 'building' };

class OuterRun<S> implements ProgramRun<S> {
	readonly stdin: Streams['stdin'];
	readonly stdout: Streams['stdout'];
	readonly stderr: Streams['stderr'];
	readonly env: Environment;
	readonly cwd: string;
	readonly colour: Context['colour'];
	readonly #factory: StateFactory<S> | undefined;
	#stage: Stage = UNBUILT;

	constructor(
		given: Omit<ProgramRun, 'state' | 'colour'>,
		factory: StateFactory<S> | undefined,
	) {
		this.stdin = given.stdin;
		this.stdout = given.stdout;
		this.stderr = given.stderr;
		this.env = given.env;
		this.cwd = given.cwd;
		this.colour = {
			out: painted(given.stdout, given.env),
			err: painted(given.stderr, given.env),
		};
		this.#factory = factory;
	}

	/** Boxed: a state built as `undefined` is not one never built. */
	static builtOf(run: object): { readonly value: unknown } | undefined {
		return #stage in run && run.#stage.is === 'built'
			? run.#stage
			: undefined;
	}

	get state(): S {
		const stage = this.#stage;
		if (stage.is === 'built') return stage.value as S;
		if (!this.#factory) return undefined as S;
		if (stage.is === 'building')
			throw new Error("A run's state was read inside its own factory");
		this.#stage = BUILDING;
		try {
			const value = this.#factory(this);
			this.#stage = { is: 'built', value };
			return value;
		} catch (error) {
			this.#stage = UNBUILT;
			throw error;
		}
	}
}

export const programRun = <S>(
	given: Omit<ProgramRun, 'state' | 'colour'>,
	factory: StateFactory<S> | undefined,
): ProgramRun<S> => new OuterRun(given, factory);

const disposerOf = (value: unknown): (() => unknown) | undefined => {
	if (
		(typeof value !== 'object' && typeof value !== 'function')
		|| value === null
	)
		return undefined;
	const disposable = value as Partial<AsyncDisposable & Disposable>;
	const dispose =
		disposable[Symbol.asyncDispose] ?? disposable[Symbol.dispose];
	return typeof dispose === 'function'
		? () => dispose.call(value)
		: undefined;
};

/**
 * Disposes `run`'s state where it was built and is disposable. A
 * disposal that throws is written to the run's own stderr as an error,
 * and answers false.
 */
export async function disposeState(
	run: ProgramRun<unknown>,
): Promise<boolean> {
	const dispose = disposerOf(OuterRun.builtOf(run)?.value);
	if (!dispose) return true;
	try {
		await dispose();
		return true;
	} catch (error) {
		lineWriter(run.stderr)(
			visibleText(`error: ${messageOf(error)}`, ['\n', '\t']),
		);
		return false;
	}
}
