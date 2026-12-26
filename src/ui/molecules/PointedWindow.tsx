import { Box, Text } from 'ink';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';

import type { Segment } from '../paint.ts';
import { useTheme } from '../theme.tsx';

export interface PointedWindowProps {
	/** Lines drawn above the window, dim, a table's header say. */
	readonly head?: readonly string[];
	/** Each line: its text, or its text in runs, each in its style. */
	readonly lines: readonly (string | readonly Segment[])[];
	/** The pointed line, -1 for none. */
	readonly at: number;
	/** The rows it may take, its head and its count among them. */
	readonly height: number;
	/** What it says when there are no lines. */
	readonly empty: string;
	/** The heading kept in view with a line, if it has one. */
	readonly headingOf?: (line: number) => number | undefined;
	/**
	 * The line each row is on, which the count counts; every line is a
	 * row by default.
	 */
	readonly rowLines?: readonly number[];
}

const windowTop = (top: number, at: number, size: number): number =>
	at < top ? at : at >= top + size ? at - size + 1 : top;

const span = (from: number, height: number, count: number): number[] =>
	Array.from(
		{ length: Math.max(0, Math.min(from + height, count) - from) },
		(_, index) => from + index,
	);

// The window moves only as far as the pointed line takes it, and that
// line's heading comes with it: up to the heading where both fit, else
// the heading drawn above the rest. A window one line tall shows the
// pointed line alone.
function windowed(
	count: number,
	at: number,
	size: number,
	last: number,
	headingOf?: (line: number) => number | undefined,
): { readonly top: number; readonly shown: readonly number[] } {
	const topOf = (height: number): number =>
		Math.max(
			0,
			Math.min(
				windowTop(last, Math.max(at, 0), height),
				count - height,
			),
		);

	const top = topOf(size);
	const heading = at < 0 ? undefined : headingOf?.(at);
	if (heading === undefined || heading >= top)
		return { top, shown: span(top, size, count) };
	if (at - heading < size)
		return { top: heading, shown: span(heading, size, count) };
	if (size < 2) return { top: at, shown: [at] };
	const below = Math.max(heading + 1, topOf(size - 1));
	return {
		top: below,
		shown: [heading, ...span(below, size - 1, count)],
	};
}

/**
 * A window over lines that scrolls to keep the pointed line and its
 * heading in view, and counts the rows it shows where it cannot show
 * them all.
 */
export function PointedWindow({
	head = [],
	lines,
	at,
	height,
	empty,
	headingOf,
	rowLines,
}: PointedWindowProps): ReactNode {
	const { pointer } = useTheme();
	const last = useRef(0);
	const fits = height - head.length;
	const { top, shown } = windowed(
		lines.length,
		at,
		Math.max(1, lines.length > fits ? fits - 1 : fits),
		last.current,
		headingOf,
	);
	useLayoutEffect(() => {
		last.current = top;
	});
	const drawn = new Set(shown);
	const rows = rowLines ?? lines.map((_, line) => line);
	const shownRows = rows.flatMap((line, row) =>
		drawn.has(line) ? [row] : [],
	);
	const first = shownRows[0];
	const end = shownRows.at(-1);
	return (
		<Box flexDirection='column'>
			{head.map((line, index) => (
				<Text
					key={`head ${index}`}
					dimColor
					wrap='truncate-end'
				>{`  ${line}`}</Text>
			))}
			{lines.length === 0 ? (
				<Text
					dimColor
					wrap='truncate-end'
				>{`  ${empty}`}</Text>
			) : (
				shown.map(line => {
					const on = line === at;
					const text = lines[line] ?? '';
					const opens = `${on ? pointer.glyph : ' '} `;
					return (
						<Text
							key={line}
							bold={on}
							color={on ? pointer.color : undefined}
							wrap='truncate-end'
						>
							{typeof text === 'string' ? (
								`${opens}${text}`
							) : (
								<>
									{opens}
									{text.map(({ text: run, style }, nth) => (
										<Text
											key={nth}
											{...style}
										>
											{run}
										</Text>
									))}
								</>
							)}
						</Text>
					);
				})
			)}
			{first === undefined
			|| end === undefined
			|| shownRows.length === rows.length ? null : (
				<Text
					dimColor
				>{`  ${first + 1} to ${end + 1} of ${rows.length}`}</Text>
			)}
		</Box>
	);
}
