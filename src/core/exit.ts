import { constants as os } from 'node:os';

import { Failure, messageOf, REFUSED, Refusal } from './errors.ts';
import { log } from './logging.ts';

/** A failure the program detected itself, or an error nothing explains. */
export const FAILED = 1;

/** A program that could not start. */
export const CANNOT_SPAWN = 127;

const SIGNAL_EXIT_BASE = 128;

/** The runner's way out of help, completion and parse errors. */
export class Exit extends Error {
	constructor(readonly code: number) {
		super(`exit ${code}`);
	}
}

/** `128 + n` for the signal numbered `n`, as a shell reports it. */
export const signalExit = (signal: NodeJS.Signals): number =>
	SIGNAL_EXIT_BASE + os.signals[signal];

/** A run an interrupt ended. */
export const INTERRUPTED: number = signalExit('SIGINT');

/** What one exit code means, as help lists it. */
export interface ExitMeaning {
	readonly code: number;
	readonly means: string;
}

/**
 * cli-core's own exit codes and what each means, the table help closes
 * on unless a program declares its own.
 */
export const EXIT_CODES: readonly ExitMeaning[] = [
	{ code: 0, means: 'done' },
	{ code: FAILED, means: 'failed' },
	{ code: REFUSED, means: 'refused or a usage error' },
	{ code: INTERRUPTED, means: 'interrupted' },
];

/**
 * A refusal exits with its code, a failure 1 with its message,
 * anything else 1 with its stack at debug.
 */
export const exitCode = (error: unknown): number => {
	if (error instanceof Exit) return error.code;
	log.error(messageOf(error));
	if (error instanceof Refusal) return error.exitCode;
	if (
		!(error instanceof Failure)
		&& error instanceof Error
		&& error.stack !== undefined
		&& error.stack !== ''
	)
		log.debug(error.stack);
	return FAILED;
};

export { REFUSED } from './errors.ts';
