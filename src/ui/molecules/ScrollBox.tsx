import { Box, Text } from 'ink';
import { memo } from 'react';
import type { Key, ReactNode } from 'react';

import { OneLine } from '../atoms/OneLine.tsx';
import { windowOf } from '../hooks/useScroll.ts';
import type { Scroll } from '../hooks/useScroll.ts';

// A row's props are its index and the row function alone, never where
// the window is, so a scroll renders only the row that entered.
const Slot = memo(function Slot({
	index,
	rowOf,
}: {
	readonly index: number;
	readonly rowOf: (index: number) => ReactNode;
}): ReactNode {
	return <OneLine>{rowOf(index)}</OneLine>;
});

/**
 * A window `height` rows tall over `count` rows, each given one
 * terminal row, which keeps a pointed row in view. Where the rows do
 * not all fit and it is two rows or taller, its last row counts the
 * rows shown. A row is drawn again only when its index or `rowOf`
 * changes, so a `rowOf` kept between renders makes a scroll cost the
 * one row that entered.
 */
export function ScrollBox({
	count,
	height,
	scroll,
	rowOf,
	keyOf,
	empty,
}: {
	readonly count: number;
	/** The rows it may take, its count line among them. */
	readonly height: number;
	readonly scroll: Scroll;
	/**
	 * The row at an index, one terminal row tall: a `Text` passes
	 * `wrap='truncate-end'` to end in `…` where it is cut, and a taller
	 * row, of which one line is shown, is its caller's to split.
	 */
	readonly rowOf: (index: number) => ReactNode;
	/** What names the row at an index as rows come and go. */
	readonly keyOf: (index: number) => Key;
	/** What it says over no rows; nothing by default. */
	readonly empty?: string;
}): ReactNode {
	const { top, size, counted } = windowOf(scroll, count, height);
	if (height < 1) return null;
	if (count < 1)
		return empty === undefined ? null : (
			<Text
				dimColor
				wrap='truncate-end'
			>{`  ${empty}`}</Text>
		);
	return (
		<Box flexDirection='column'>
			{Array.from({ length: size }, (_, row) => (
				<Slot
					key={keyOf(top + row)}
					index={top + row}
					rowOf={rowOf}
				/>
			))}
			{counted ? (
				<Text
					dimColor
					wrap='truncate-end'
				>{`  ${top + 1} to ${top + size} of ${count}`}</Text>
			) : null}
		</Box>
	);
}
