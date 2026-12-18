import {
	appendFileSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

import type { Awaitable } from '../core/command.ts';
import { messageOf } from '../core/errors.ts';
import { FAILED } from '../core/exit.ts';
import type { OutputStream } from '../core/streams.ts';
import { lineWriter } from '../core/streams.ts';
import { visibleText } from '../core/text.ts';
import { LOOKS } from '../ui/glyphs.ts';
import { LOG_MODE, spawnChild, SpawnFailure } from './spawn.ts';
import type { RunStreams } from './spawn.ts';

/** How much of a failed logged check's output its report shows. */
const TAIL_LINES = 20;

const OUTPUT_INDENT = '    ';

/**
 * How a check ended: a failure carries the fix for it, the check's own
 * `fix` or empty for one that threw, and may carry the lines of its
 * output the report shows under it.
 */
export type CheckOutcome =
	| { readonly ok: true; readonly detail: string }
	| {
			readonly ok: false;
			readonly detail: string;
			readonly fix: string;
			readonly output?: readonly string[];
	  };

/** One named, independent probe, one line of a report. */
export interface Check {
	readonly name: string;
	run(): Awaitable<CheckOutcome>;
	/** The fix a failure shows when `run` throws; none by default. */
	readonly fix?: string;
}

/** A check's outcome under the check's name. */
export type NamedOutcome = CheckOutcome & { readonly name: string };

/**
 * A check that runs `runs` in turn in `cwd`, stopping at the first that
 * fails, with all their output in `log`, relative to `cwd`, in the
 * order they wrote it. A failure shows the last `tail` lines of it, 20
 * by default, and its fix is `fix`, by default to read the log.
 */
export interface LoggedCheck {
	readonly runs: readonly (readonly string[])[];
	readonly cwd: string;
	readonly log: string;
	readonly tail?: number;
	readonly fix?: string;
}

type Settled<R> =
	| { readonly ok: true; readonly value: R }
	| { readonly ok: false; readonly error: unknown };

/**
 * Starts `run` on every item at once and hands each result to `each` in
 * the order of `items`, as soon as it and every one before it have
 * settled. Rejects with the first error in that order, once the results
 * before it are handed on.
 */
export async function allInOrder<T, R>(
	items: readonly T[],
	run: (item: T) => Awaitable<R>,
	each: (result: R, item: T) => void,
): Promise<void> {
	const settled = items.map(async (item): Promise<Settled<R>> => {
		try {
			return { ok: true, value: await run(item) };
		} catch (error) {
			return { ok: false, error };
		}
	});
	for (const [index, item] of items.entries()) {
		const result = await settled[index]!;
		if (!result.ok) throw result.error;
		each(result.value, item);
	}
}

const plural = (count: number): string =>
	`${count} ${count === 1 ? 'check' : 'checks'}`;

function reportLines({ name, ...outcome }: NamedOutcome): string[] {
	const head = (glyph: string, ...rest: string[]) =>
		[glyph, name, ...rest.map(part => visibleText(part))]
			.filter(part => part !== '')
			.join(' ');

	if (outcome.ok) return [head(LOOKS.done.glyph, outcome.detail)];
	return [
		outcome.fix === ''
			? head(LOOKS.failed.glyph, outcome.detail)
			: head(LOOKS.failed.glyph, outcome.detail, '—', outcome.fix),
		...(outcome.output ?? []).map(
			line => `${OUTPUT_INDENT}${visibleText(line, ['\t'])}`,
		),
	];
}

const failedWith = (error: unknown, fix = ''): CheckOutcome => ({
	ok: false,
	detail: messageOf(error),
	fix,
});

/**
 * Runs the checks at once and hands each named outcome to `each`, in
 * the order given, once those before it have ended; a check that throws
 * fails with its message and its `fix`. Answers every outcome in order.
 */
export async function checkOutcomes(
	checks: readonly Check[],
	each: (outcome: NamedOutcome) => void = () => {},
): Promise<NamedOutcome[]> {
	const outcomes: NamedOutcome[] = [];
	await allInOrder(
		checks,
		async check => {
			try {
				return await check.run();
			} catch (error) {
				return failedWith(error, check.fix);
			}
		},
		(outcome, { name }) => {
			const named = { name, ...outcome };
			outcomes.push(named);
			each(named);
		},
	);
	return outcomes;
}

/**
 * Reports each of `checkOutcomes` on `out`'s stdout, or on `out`, as
 * `✓ name detail` or `✗ name detail — fix` over its output, then the
 * failures by name, after flushing `out`'s invocation when it carries
 * one. Answers `FAILED` when any check failed, else 0.
 */
export async function runChecks(
	checks: readonly Check[],
	out: OutputStream | Pick<RunStreams, 'stdout' | 'invocation'>,
): Promise<number> {
	const { stdout, invocation } =
		'stdout' in out ? out : { stdout: out, invocation: undefined };
	invocation?.flush();
	const write = lineWriter(stdout);
	const outcomes = await checkOutcomes(checks, outcome => {
		for (const line of reportLines(outcome)) write(line);
	});
	const failed = outcomes
		.filter(outcome => !outcome.ok)
		.map(({ name }) => name);
	write(
		failed.length === 0
			? `${plural(checks.length)} passed`
			: `${failed.length} of ${plural(checks.length)} failed: ${failed.join(', ')}`,
	);
	return failed.length === 0 ? 0 : FAILED;
}

async function exitOf(
	argv: readonly string[],
	cwd: string,
	log: string,
): Promise<number> {
	try {
		const child = await spawnChild(
			{ title: argv[0] ?? '', cwd, argv },
			{ output: { logFile: log } },
		);
		return await child.exited;
	} catch (error) {
		if (!(error instanceof SpawnFailure)) throw error;
		appendFileSync(log, `${error.message}\n`);
		return error.code;
	}
}

const tailOf = (text: string, count: number): string[] => {
	const trimmed = text.trimEnd();
	return trimmed === '' ? [] : trimmed.split('\n').slice(-count);
};

/** A check that runs programs in turn, its output to a log. */
export function loggedCheck(
	name: string,
	{ runs, cwd, log, tail = TAIL_LINES, fix }: LoggedCheck,
): Check {
	const file = resolve(cwd, log);
	return {
		name,
		async run() {
			const started = performance.now();
			mkdirSync(dirname(file), { recursive: true });
			// Removed, not truncated, so a link left where the log goes is
			// replaced rather than written through.
			rmSync(file, { force: true });
			writeFileSync(file, '', { flag: 'wx', mode: LOG_MODE });
			let code = 0;
			for (const argv of runs) {
				code = await exitOf(argv, cwd, file);
				if (code !== 0) break;
			}
			const time = `${((performance.now() - started) / 1000).toFixed(1)} s`;
			if (code === 0) return { ok: true, detail: time };
			return {
				ok: false,
				detail: `exit ${code}, ${time}`,
				fix: fix ?? `read ${file}`,
				output: tailOf(readFileSync(file, 'utf8'), tail),
			};
		},
	};
}
