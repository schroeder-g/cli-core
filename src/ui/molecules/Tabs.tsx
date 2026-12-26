import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

import { tabAt } from '../hooks/useTabs.ts';
import { useTheme } from '../theme.tsx';

/** The columns between two labels of the row. */
const GAP = 2;

/** What stands for a run of labels the row hides. */
const HIDDEN_RUN = '…';

export interface Tab {
	/** Unlike every other tab's: a body mounts afresh under each. */
	readonly id: string;
	readonly label: string;
	readonly body: ReactNode;
}

/** The labels a row draws, and whether a `…` stands on each side. */
interface Shown {
	readonly start: number;
	/** One past the last label drawn. */
	readonly end: number;
	readonly before: boolean;
	readonly after: boolean;
}

/**
 * The labels of those `widths` wide that a row of `width` columns
 * draws: from the first where the one at `at` then fits, else from the
 * furthest back that keeps it in, and on while they fit. A label with
 * no room for a `…` beside it is drawn alone.
 */
function shownOf(
	widths: readonly number[],
	at: number,
	width: number,
): Shown {
	const marker = Bun.stringWidth(HIDDEN_RUN) + GAP;

	const fits = (start: number, end: number): boolean =>
		widths
			.slice(start, end)
			.reduce((sum, each) => sum + each + GAP, -GAP)
			+ (start > 0 ? marker : 0)
			+ (end < widths.length ? marker : 0)
		<= width;

	const starts = Array.from({ length: at + 1 }, (_, start) => start);
	const start = starts.find(each => fits(each, at + 1));
	// Room for one `…` at most, which only a tab past the first can lack.
	if (start === undefined) {
		const before = (widths[at] ?? 0) + marker <= width;
		return { start: at, end: at + 1, before, after: false };
	}
	const ends = Array.from(
		{ length: widths.length - at },
		(_, past) => at + 1 + past,
	);
	const end = ends.findLast(each => fits(start, each)) ?? at + 1;
	return { start, end, before: start > 0, after: end < widths.length };
}

/**
 * A row of tab labels over the selected tab's body, in `width` columns.
 * The selected label is bold in the theme's accent and always in the
 * row, `…` standing for the labels hidden on either side. Only the
 * selected body is mounted; `at` past either end selects the nearest.
 */
export function Tabs({
	tabs,
	at,
	width,
}: {
	readonly tabs: readonly Tab[];
	readonly at: number;
	readonly width: number;
}): ReactNode {
	const { accent } = useTheme();
	const on = tabAt(at, tabs.length);
	const selected = tabs[on];
	if (selected === undefined) return null;
	const { start, end, before, after } = shownOf(
		tabs.map(tab => Bun.stringWidth(tab.label)),
		on,
		width,
	);
	const gap = ' '.repeat(GAP);
	return (
		<Box
			flexDirection='column'
			width={width}
		>
			<Text wrap='truncate-end'>
				{before ? <Text dimColor>{`${HIDDEN_RUN}${gap}`}</Text> : null}
				{tabs.slice(start, end).map((tab, past) => (
					<Text key={tab.id}>
						{past === 0 ? '' : gap}
						{tab === selected ? (
							<Text
								bold
								color={accent}
							>
								{tab.label}
							</Text>
						) : (
							<Text dimColor>{tab.label}</Text>
						)}
					</Text>
				))}
				{after ? <Text dimColor>{`${gap}${HIDDEN_RUN}`}</Text> : null}
			</Text>
			<Box
				key={selected.id}
				flexDirection='column'
			>
				{selected.body}
			</Box>
		</Box>
	);
}
