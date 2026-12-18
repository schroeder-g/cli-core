/** A usage error, or a {@link Refusal} that names no other code. */
export const REFUSED = 2;

/** What a refusal carries beside its reason. */
export interface RefusalOptions {
	/** Lines shown under the reason. */
	readonly detail?: readonly string[];
	/** The code the run exits with, `REFUSED` by default. */
	readonly code?: number;
	/** Command lines to try instead; a `<SPEC>` word stands for a value. */
	readonly try?: readonly string[];
}

/**
 * The program declines to proceed, before or between steps: the run
 * exits with its code, `REFUSED` unless it names another.
 */
export class Refusal extends Error {
	override readonly name = 'Refusal';
	readonly detail: readonly string[];
	readonly exitCode: number;
	readonly try: readonly string[];

	constructor(
		message: string,
		{
			detail = [],
			code = REFUSED,
			try: spellings = [],
		}: RefusalOptions = {},
	) {
		super(message);
		this.detail = detail;
		this.exitCode = code;
		this.try = spellings;
	}
}

/**
 * A refusal written as Optique writes a parse error: the usage atop the
 * leaf's help page, then `Error: <reason>`; exit 2.
 */
export class UsageError extends Refusal {
	constructor(
		reason: string,
		{
			detail,
			try: spellings,
		}: Pick<RefusalOptions, 'detail' | 'try'> = {},
	) {
		super(reason, { detail, try: spellings });
	}
}

/** A failure the program detected itself, such as a busy port: exit 1. */
export class Failure extends Error {
	override readonly name = 'Failure';
}

/**
 * The code a system error carries, such as `ENOENT`; `undefined` for
 * anything else.
 */
export const codeOf = (error: unknown): string | undefined =>
	error instanceof Error && 'code' in error
		? String(error.code)
		: undefined;

/** An error's message, or the text of whatever else was thrown. */
export const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);
