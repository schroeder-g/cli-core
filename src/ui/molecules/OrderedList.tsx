import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

/** One entry of an `OrderedList`, and the list nested under it. */
export interface OrderedItem {
	readonly label: string;
	readonly items?: readonly OrderedItem[];
}

/**
 * `items` numbered from 1, the numbers right-aligned to the widest, one
 * to a row cut at the edge. A nested list counts from 1 again, under
 * its parent's label.
 */
export function OrderedList({
	items,
}: {
	readonly items: readonly OrderedItem[];
}): ReactNode {
	const width = `${items.length}.`.length;
	return (
		<Box
			flexDirection='column'
			flexShrink={0}
		>
			{items.map(({ label, items: nested }, at) => (
				<Box
					key={`${at} ${label}`}
					flexDirection='column'
				>
					<Text wrap='truncate-end'>
						{`${`${at + 1}.`.padStart(width)} ${label.replace(/[\r\n]+/g, ' ')}`}
					</Text>
					{nested === undefined ? null : (
						<Box
							flexDirection='column'
							paddingLeft={width + 1}
						>
							<OrderedList items={nested} />
						</Box>
					)}
				</Box>
			))}
		</Box>
	);
}
