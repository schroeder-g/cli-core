import type { Context } from './command.ts';
import { exitCode, FAILED } from './exit.ts';
import type { Streams } from './streams.ts';
import { writersOver } from './writers.ts';
import type { Environment } from './xdg.ts';

/**
 * Where a program's spec holds its state's factory: set by cli-core's
 * definer, never a program's own key.
 */
export const STATE: unique symbol = Symbol('cli-core.state');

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
 * Builds a run's state from the run, which holds no state yet; called
 * once per outer run, on the state's first read.
 */
export type StateFactory<S> = (run: Omit<ProgramRun, 'state'>) => S;

/**
 * A run's state: its factory, whether it is being built, and what it
 * built.
 */
interface Held {
	readonly factory: StateFactory<unknown> | undefined;
	building: boolean;
	built?: { readonly value: unknown };
}

/** The state each run holds, by the run. */
const HELD = new WeakMap<object, Held>();

/** A call's run, its state read through the prototype. */
class OuterRun<S> implements ProgramRun<S> {
	readonly stdin: Streams['stdin'];
	readonly stdout: Streams['stdout'];
	readonly stderr: Streams['stderr'];
	readonly env: Environment;
	readonly cwd: string;
	readonly colour: Context['colour'];

	constructor(
		given: Omit<ProgramRun, 'state' | 'colour'>,
		factory: StateFactory<S> | undefined,
	) {
		this.stdin = given.stdin;
		this.stdout = given.stdout;
		this.stderr = given.stderr;
		this.env = given.env;
		this.cwd = given.cwd;
		this.colour = writersOver(given, given.env).colour;
		HELD.set(this, { factory, building: false });
	}

	get state(): S {
		const held = HELD.get(this);
		if (held?.built !== undefined) return held.built.value as S;
		if (held?.factory === undefined) return undefined as S;
		if (held.building)
			throw new Error("A run's state was read inside its own factory");
		held.building = true;
		try {
			held.built = { value: held.factory(this) };
		} finally {
			held.building = false;
		}
		return held.built.value as S;
	}
}

/**
 * The run of one call over `given`, its state built by `factory` on its
 * first read; none where there is no factory.
 */
export const programRun = <S>(
	given: Omit<ProgramRun, 'state' | 'colour'>,
	factory: StateFactory<S> | undefined,
): ProgramRun<S> => new OuterRun(given, factory);

const disposerOf = (value: unknown): (() => unknown) | undefined => {
	if (typeof value !== 'object' || value === null) return undefined;
	const disposable = value as Partial<AsyncDisposable & Disposable>;
	const dispose =
		disposable[Symbol.asyncDispose] ?? disposable[Symbol.dispose];
	return typeof dispose === 'function'
		? () => dispose.call(value)
		: undefined;
};

/**
 * `code`, once `run`'s state is disposed, where it was built and is
 * disposable: a disposal that throws is written as a failure, and turns
 * a code of 0 into 1.
 */
export async function disposed(
	run: ProgramRun<unknown>,
	code: number,
): Promise<number> {
	const built = HELD.get(run)?.built;
	const dispose =
		built === undefined ? undefined : disposerOf(built.value);
	if (dispose === undefined) return code;
	try {
		await dispose();
		return code;
	} catch (error) {
		exitCode(error);
		return code === 0 ? FAILED : code;
	}
}
