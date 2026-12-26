import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { mean, percentile as ranked, round } from 'es-toolkit/math';

import { messageOf } from '../../src/core/errors.ts';
import { LogFollower } from '../../src/process/follower.ts';
import { open } from '../../src/testing/screen.ts';
import {
	logViewer,
	presentView,
	WHOLE_SCREEN,
} from '../../src/ui/screen.ts';
import type { Exit } from '../../src/ui/screen.ts';

const COLUMNS = 200;

const ROWS = 120;

const LINES = 10_000;

const STEPS = 200;

/** Frames scrolled and thrown away before the first one measured. */
const WARM_UP = 10;

const ROUNDS = 3;

/** How far apart the rounds' medians may lie, over the lowest. */
const SPREAD = 0.2;

const TARGET_MS = 16;

/**
 * The pause before a key, longer than Ink's 34 ms render throttle: a
 * key sent inside that window times the throttle, not the screen.
 */
const SETTLE_MS = 50;

const FRAME_TIMEOUT_MS = 4000;

/** How long a view has to end on q. */
const QUIT_GRACE_MS = 2000;

/** The screen's tail a missing frame shows. */
const TAIL = 800;

/** Where Ink begins and ends each frame it writes. */
const FRAME_START = '\u001b[?2026h';

const FRAME_END = '\u001b[?2026l';

const BASELINE = join(import.meta.dir, 'baseline.json');

const USAGE = `usage: log-viewer.ts [--check-spread | --against <file>]
  (no flag)         measures once; writes baseline.json beside the script if absent
  --check-spread    ${ROUNDS} rounds; exits 1 when their medians differ by ${SPREAD * 100}% or more
  --against <file>  ${ROUNDS} rounds; exits 1 when the median p95 is over ${TARGET_MS} ms or
                    bytes_per_frame is over the file's, 2 when the file is unusable`;

export interface Measure {
	readonly frame_ms_p50: number;
	readonly frame_ms_p95: number;
	readonly bytes_per_frame: number;
	readonly frames: number;
	readonly columns: number;
	readonly rows: number;
	readonly lines: number;
	readonly bun: string;
}

/**
 * Waits out `SETTLE_MS` spinning, not sleeping: on a loaded M2 Max,
 * rounds that slept failed the spread check more often.
 */
async function settle(): Promise<void> {
	const until = performance.now() + SETTLE_MS;
	while (performance.now() < until)
		await new Promise(resolve => setImmediate(resolve));
}

/** The nearest-rank percentile of `values`, `at` from 0 to 1. */
export function percentile(
	values: readonly number[],
	at: number,
): number {
	if (values.length === 0) throw new Error('no values');
	return ranked(values, at * 100);
}

/** The bytes of each whole frame in `raw`, its markers included. */
export const frameBytes = (raw: string): number[] =>
	raw
		.split(FRAME_START)
		.slice(1)
		.flatMap(frame => {
			const end = frame.indexOf(FRAME_END);
			return end === -1
				? []
				: [
						Buffer.byteLength(
							FRAME_START + frame.slice(0, end) + FRAME_END,
						),
					];
		});

/**
 * The bytes of the one frame a key drew, so time and bytes share a
 * unit.
 */
export function keyFrame(raw: string): number {
	const [bytes, ...more] = frameBytes(raw);
	if (bytes === undefined || more.length > 0)
		throw new Error(
			`a key drew ${frameBytes(raw).length} frames; the measure takes one`,
		);
	return bytes;
}

/** Whether the rounds' medians lie within `SPREAD` of the lowest. */
export function spreadOk(medians: readonly number[]): boolean {
	const lowest = Math.min(...medians);
	return (Math.max(...medians) - lowest) / lowest < SPREAD;
}

export function withinTarget(
	now: Pick<Measure, 'frame_ms_p95' | 'bytes_per_frame'>,
	baseline: Pick<Measure, 'bytes_per_frame'>,
): boolean {
	return (
		now.frame_ms_p95 <= TARGET_MS
		&& now.bytes_per_frame <= baseline.bytes_per_frame
	);
}

/** The baseline `text` holds; throws unless it measured this workload. */
export function baselineOf(text: string): Measure {
	const read = JSON.parse(text) as Partial<Measure> | null;
	if (!Number.isFinite(read?.bytes_per_frame))
		throw new Error('it holds no bytes_per_frame');
	const workload = { columns: COLUMNS, rows: ROWS, lines: LINES };
	for (const [field, ours] of Object.entries(workload)) {
		const theirs = read?.[field as keyof typeof workload];
		if (theirs !== ours)
			throw new Error(`its ${field} is ${theirs}, this run's ${ours}`);
	}
	return read as Measure;
}

const logLine = (source: string, at: number): string => {
	const level =
		at % 17 === 0 ? 'ERROR' : at % 5 === 0 ? 'WARN' : 'INFO';
	return `2026-01-01T00:00:00.000Z ${level} ${source} GET http://localhost:9000/items/${at} 200 ${at % 90}ms request=${at}`;
};

/** A follower holding `LINES` lines, read from two files under `dir`. */
function follower(dir: string): LogFollower {
	const sources = ['api', 'web'].map(name => ({
		name,
		file: join(dir, `${name}.log`),
	}));
	for (const { name, file } of sources)
		writeFileSync(
			file,
			Array.from(
				{ length: LINES / sources.length },
				(_, at) => `${logLine(name, at)}\n`,
			).join(''),
		);
	const logs = new LogFollower(() => sources, { keep: LINES });
	logs.read();
	logs.follow();
	return logs;
}

/**
 * Opens the log screen over `logs` and scrolls it back a line a key,
 * each key sent once the last one's frame has ended.
 */
async function scroll(
	logs: LogFollower,
): Promise<{ times: number[]; bytes: number[] }> {
	let written = '';
	let framed: (() => void) | undefined;

	const {
		input,
		out: screen,
		pending,
	} = open(
		(stdin, out) => {
			const write = out.write.bind(out) as (
				...args: unknown[]
			) => boolean;
			out.write = ((...args: unknown[]) => {
				const chunk = String(args[0]);
				written += chunk;
				if (chunk.includes(FRAME_END)) framed?.();
				return write(...args);
			}) as typeof out.write;
			return presentView({
				io: { stdin, stdout: out, stderr: out },
				refusal: 'the benchmark needs a terminal',
				view: logViewer,
				props: (exit: Exit<'back'>) => ({
					logs,
					title: 'bench logs',
					onBack: () => exit.done('back'),
				}),
				presentation: WHOLE_SCREEN,
			});
		},
		{ columns: COLUMNS, rows: ROWS },
	);

	/** How long `act` takes to end a frame. */
	const frameAfter = async (act: () => void): Promise<number> => {
		const { promise, resolve, reject } =
			Promise.withResolvers<number>();
		const timer = setTimeout(() => {
			const tail = stripVTControlCharacters(screen.text()).slice(-TAIL);
			reject(
				new Error(`no frame was drawn; the screen reads:\n${tail}`),
			);
		}, FRAME_TIMEOUT_MS);
		const start = performance.now();
		framed = () => resolve(performance.now() - start);
		act();
		try {
			return await promise;
		} finally {
			clearTimeout(timer);
			framed = undefined;
		}
	};

	const times: number[] = [];
	const bytes: number[] = [];
	try {
		await frameAfter(() => {});
		await settle();
		for (let step = 0; step < WARM_UP + STEPS; step++) {
			written = '';
			const time = await frameAfter(() => input.write('k'));
			await settle();
			if (step < WARM_UP) continue;
			times.push(time);
			bytes.push(keyFrame(written));
		}
	} finally {
		input.write('q');
		await Promise.race([pending, Bun.sleep(QUIT_GRACE_MS)]);
	}
	return { times, bytes };
}

async function measure(): Promise<Measure> {
	const dir = mkdtempSync(join(tmpdir(), 'cli-core-bench-'));

	const remove = () => rmSync(dir, { recursive: true, force: true });

	// A signal skips `finally`.
	const interrupted = () => {
		remove();
		process.exit(130);
	};

	process.once('SIGINT', interrupted);
	process.once('SIGTERM', interrupted);
	try {
		const logs = follower(dir);
		try {
			const { times, bytes } = await scroll(logs);
			return {
				frame_ms_p50: round(percentile(times, 0.5), 2),
				frame_ms_p95: round(percentile(times, 0.95), 2),
				bytes_per_frame: Math.round(mean(bytes)),
				frames: bytes.length,
				columns: COLUMNS,
				rows: ROWS,
				lines: logs.snapshot().visible.length,
				bun: Bun.version,
			};
		} finally {
			logs.close();
		}
	} finally {
		process.removeListener('SIGINT', interrupted);
		process.removeListener('SIGTERM', interrupted);
		remove();
	}
}

async function rounds(): Promise<Measure[]> {
	const measured: Measure[] = [];
	for (let at = 0; at < ROUNDS; at++) measured.push(await measure());
	return measured;
}

async function checkSpread(): Promise<number> {
	const measured = await rounds();
	if (spreadOk(measured.map(one => one.frame_ms_p50))) {
		console.log('spread_ok');
		return 0;
	}
	for (const one of measured) console.log(JSON.stringify(one));
	return 1;
}

async function against(file: string): Promise<number> {
	let baseline: Measure;
	try {
		baseline = baselineOf(readFileSync(file, 'utf8'));
	} catch (error) {
		console.error(`unusable baseline ${file}: ${messageOf(error)}`);
		return 2;
	}
	const measured = await rounds();

	const middle = (field: 'frame_ms_p50' | 'frame_ms_p95') =>
		percentile(
			measured.map(one => one[field]),
			0.5,
		);

	const now: Measure = {
		...(measured[0] as Measure),
		frame_ms_p50: middle('frame_ms_p50'),
		frame_ms_p95: middle('frame_ms_p95'),
		bytes_per_frame: Math.max(
			...measured.map(one => one.bytes_per_frame),
		),
	};
	if (withinTarget(now, baseline)) {
		console.log('within_target');
		return 0;
	}
	console.log(`now      ${JSON.stringify(now)}`);
	console.log(`baseline ${JSON.stringify(baseline)}`);
	console.log(
		`rounds' p95 ${measured.map(one => one.frame_ms_p95).join(' ')}, limit ${TARGET_MS}`,
	);
	return 1;
}

async function record(): Promise<number> {
	const now = await measure();
	console.log(JSON.stringify(now));
	if (!existsSync(BASELINE)) {
		writeFileSync(BASELINE, `${JSON.stringify(now, null, '\t')}\n`);
		console.error(`wrote ${BASELINE}`);
	}
	return 0;
}

async function main(args: readonly string[]): Promise<number> {
	// Pinned before Ink and React load, which is when a view opens: else
	// the bytes follow the shell's colours and the times React's build.
	process.env.FORCE_COLOR = '3';
	process.env.NODE_ENV = 'development';
	const [flag, file] = args;
	if (args.length === 0) return record();
	if (args.length === 1 && flag === '--check-spread')
		return checkSpread();
	if (args.length === 2 && flag === '--against' && file !== undefined)
		return against(file);
	if (args.length === 1 && (flag === '--help' || flag === '-h')) {
		console.log(USAGE);
		return 0;
	}
	console.error(USAGE);
	return 2;
}

if (import.meta.main)
	process.exitCode = await main(process.argv.slice(2));
