import { Box, Text } from 'ink';
import { memo } from 'react';
import type { Key, ReactNode } from 'react';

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
	return (
		<Box
			height={1}
			flexShrink={0}
			overflow='hidden'
		>
			{rowOf(index)}
		</Box>
	);
});

/**
 * A window `height` rows tall over `count` rows, each one terminal row
 * and cut to it, with a count of the rows shown on its last row where
 * they do not all fit. A row is drawn again only when its index or
 * `rowOf` changes, so a `rowOf` kept between renders makes a scroll
 * cost the one row that entered.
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
	/** The row at an index, one terminal row tall. */
	readonly rowOf: (index: number) => ReactNode;
	/** What names the row at an index as rows come and go. */
	readonly keyOf: (index: number) => Key;
	/** What it says over no rows; nothing by default. */
	readonly empty?: string;
}): ReactNode {
	const { top, size } = windowOf(scroll, count, height);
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
			{size === count || height < 2 ? null : (
				<Text
					dimColor
					wrap='truncate-end'
				>{`  ${top + 1} to ${top + size} of ${count}`}</Text>
			)}
		</Box>
	);
}
