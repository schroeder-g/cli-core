import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

/** Where Ink begins and ends each frame it writes. */
const FRAME_START = '\u001b[?2026h';

const FRAME_END = '\u001b[?2026l';

const BASELINE = join(import.meta.dir, 'baseline.json');

interface Measure {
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
 * Waits out `SETTLE_MS` with the loop kept turning: with a sleep in its
 * place the rounds' medians would not stay within `SPREAD`.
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
	const sorted = values.toSorted((a, b) => a - b);
	const value = sorted[Math.max(0, Math.ceil(at * sorted.length) - 1)];
	if (value === undefined) throw new Error('no values');
	return value;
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

	const { input, pending } = open(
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
		const timer = setTimeout(
			() => reject(new Error('no frame was drawn')),
			FRAME_TIMEOUT_MS,
		);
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
	await frameAfter(() => {});
	await settle();
	for (let step = 0; step < WARM_UP + STEPS; step++) {
		written = '';
		const time = await frameAfter(() => input.write('k'));
		await settle();
		if (step < WARM_UP) continue;
		times.push(time);
		bytes.push(...frameBytes(written));
	}
	input.write('q');
	await pending;
	return { times, bytes };
}

const hundredths = (value: number): number =>
	Math.round(value * 100) / 100;

async function measure(): Promise<Measure> {
	const dir = mkdtempSync(join(tmpdir(), 'cli-core-bench-'));
	try {
		const logs = follower(dir);
		try {
			const { times, bytes } = await scroll(logs);
			return {
				frame_ms_p50: hundredths(percentile(times, 0.5)),
				frame_ms_p95: hundredths(percentile(times, 0.95)),
				bytes_per_frame: Math.round(
					bytes.reduce((sum, one) => sum + one, 0) / bytes.length,
				),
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
		rmSync(dir, { recursive: true, force: true });
	}
}

async function checkSpread(): Promise<number> {
	const rounds: Measure[] = [];
	for (let round = 0; round < ROUNDS; round++)
		rounds.push(await measure());
	const medians = rounds.map(round => round.frame_ms_p50);
	const lowest = Math.min(...medians);
	if ((Math.max(...medians) - lowest) / lowest < SPREAD) {
		console.log('spread_ok');
		return 0;
	}
	for (const round of rounds) console.log(JSON.stringify(round));
	return 1;
}

async function against(file: string): Promise<number> {
	const baseline = JSON.parse(readFileSync(file, 'utf8')) as Measure;
	const now = await measure();
	if (
		now.frame_ms_p95 <= TARGET_MS
		&& now.bytes_per_frame <= baseline.bytes_per_frame
	) {
		console.log('within_target');
		return 0;
	}
	console.log(JSON.stringify(now));
	console.log(JSON.stringify(baseline));
	return 1;
}

async function record(): Promise<number> {
	const now = await measure();
	console.log(JSON.stringify(now));
	if (!existsSync(BASELINE))
		writeFileSync(BASELINE, `${JSON.stringify(now, null, '\t')}\n`);
	return 0;
}

async function main(args: readonly string[]): Promise<number> {
	// Ink's colours, and so the bytes, would otherwise follow the shell the
	// benchmark runs in. Set before Ink loads, which is when a view opens.
	process.env.FORCE_COLOR = '3';
	const [flag, file] = args;
	if (flag === undefined) return record();
	if (flag === '--check-spread') return checkSpread();
	if (flag === '--against' && file !== undefined) return against(file);
	console.error(
		'usage: log-viewer.ts [--check-spread | --against <file>]',
	);
	return 2;
}

if (import.meta.main)
	process.exitCode = await main(process.argv.slice(2));
