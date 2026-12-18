import type { ProgramSpec, RefusalReport } from '../spec.ts';
import type { Context } from '../command.ts';
import { Refusal, UsageError } from '../errors.ts';
import { exitCode } from '../exit.ts';
import type { ProgramRun } from '../run.ts';
import { visibleText } from '../text.ts';

const DETAIL_INDENT = '  ';

const TRY_LABEL = 'Try: ';

/** Kept as they are; any other control character shows as `\xNN`. */
const VISIBLE_SPACING = ['\n', '\t'];

const reportUnder =
	(label: string) =>
	(
		{ message, detail }: Pick<RefusalReport, 'message' | 'detail'>,
		write: (line: string) => void,
	) => {
		write(visibleText(`${label}${message}`, VISIBLE_SPACING));
		for (const line of detail.flatMap(text => text.split('\n')))
			write(visibleText(`${DETAIL_INDENT}${line}`, VISIBLE_SPACING));
	};

const writeRefusal = reportUnder('error: ');

/** Labelled `Error: ` as Optique labels a usage error under its usage. */
export const writeUsageError = reportUnder('Error: ');

const errorJson = ({
	message,
	detail,
	try: spellings = [],
}: RefusalReport) => ({
	error: message,
	...(detail.length === 0 ? {} : { detail }),
	...(spellings.length === 0 ? {} : { try: spellings }),
});

export type LineWriters = Pick<Context, 'out' | 'err'>;

export interface RefusalHooks<S> {
	readonly spec: Pick<
		ProgramSpec<Context, unknown, S>,
		'refusal' | 'refusalJson'
	>;
	readonly run: ProgramRun<S>;
}

interface ReportTarget<S> extends RefusalHooks<S> {
	readonly write: LineWriters;
	readonly json: boolean;
}

const refusalDocument = <S>(
	{ spec: { refusalJson }, run }: RefusalHooks<S>,
	report: RefusalReport,
	thrown?: Refusal,
): string | undefined => {
	const own = () => JSON.stringify(errorJson(report));

	if (!refusalJson) return own();
	try {
		// `JSON.stringify` answers `undefined` for `undefined`, whatever its
		// signature says, and then no document is written.
		return JSON.stringify(refusalJson(report, thrown, run));
	} catch {
		return own();
	}
};

/** A `Try: ` line per spelling, its control characters escaped. */
export const tryLines = ({
	try: spellings = [],
}: Pick<RefusalReport, 'try'>): string[] =>
	spellings.map(spelling => visibleText(`${TRY_LABEL}${spelling}`));

/** The one writer of a refusal's `Try: ` lines and JSON document. */
export const reported = <S>(
	target: ReportTarget<S>,
	report: RefusalReport,
	thrown?: Refusal,
) => {
	for (const line of tryLines(report)) target.write.err(line);
	const document = target.json
		? refusalDocument(target, report, thrown)
		: undefined;
	if (document !== undefined) target.write.out(document);
};

/**
 * Reports `refusal` to stderr, by the spec's `refusal` hook if any, and
 * as JSON to stdout when `target.json`; answers its exit code.
 */
export const refused = <S>(
	refusal: Refusal,
	target: ReportTarget<S>,
) => {
	const report: RefusalReport = {
		message: refusal.message,
		detail: refusal.detail,
		code: refusal.exitCode,
		try: refusal.try,
		usage: refusal instanceof UsageError,
	};
	(target.spec.refusal ?? writeRefusal)(
		report,
		target.write.err,
		target.run,
	);
	reported(target, report, refusal);
	return report.code;
};

/** The exit code of what a run threw, a refusal reported by `refused`. */
export const ended = <S>(
	error: unknown,
	target: ReportTarget<S>,
): number =>
	error instanceof Refusal ? refused(error, target) : exitCode(error);
