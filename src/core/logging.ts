import {
	configure,
	getLogger,
	getTextFormatter,
} from '@logtape/logtape';
import type {
	Logger,
	LogLevel,
	LogRecord,
	Sink,
} from '@logtape/logtape';

import { lineWriter } from './streams.ts';
import { visibleText } from './text.ts';

const CATEGORY = 'cli';

const META_CATEGORY = ['logtape', 'meta'];

export type { Logger, LogLevel } from '@logtape/logtape';

/**
 * The program's logger, category `cli`. In a run it writes to the run's
 * stderr from the level its globals name up: `info`, `error` under
 * `-q`, `debug` under `-v`, `trace` under `-vv`. Outside a run it
 * writes nothing until `configureLogging` routes it.
 */
export const log: Logger = getLogger(CATEGORY);

const format = getTextFormatter({
	timestamp: 'none',
	level: 'full',
	value: 'bare',
	format: ({ level, message }) => `${level}: ${message}`,
});

const line = (record: LogRecord): string =>
	// A path or a child's output in a message must neither drive the
	// terminal nor hide what it says.
	visibleText(format(record).trimEnd(), ['\n', '\t']);

/**
 * Routes the program's log to `write`, stderr by default, one line per
 * record from `level` up, with hidden characters escaped. A later call
 * replaces the earlier setup.
 */
export async function configureLogging(
	level: LogLevel,
	write: (text: string) => void = lineWriter(process.stderr),
): Promise<void> {
	const stderr: Sink = record => {
		write(line(record));
	};

	await configure({
		reset: true,
		sinks: { stderr },
		loggers: [
			{ category: CATEGORY, lowestLevel: level, sinks: ['stderr'] },
			{
				category: META_CATEGORY,
				lowestLevel: 'warning',
				sinks: ['stderr'],
			},
		],
	});
}
