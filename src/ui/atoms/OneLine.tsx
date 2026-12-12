import { Box } from 'ink';
import type { ReactNode } from 'react';

/** One terminal row: what would wrap onto the next is cut off. */
export function OneLine({
	children,
}: {
	readonly children: ReactNode;
}): ReactNode {
	return (
		<Box
			height={1}
			overflow='hidden'
			flexShrink={0}
		>
			{children}
		</Box>
	);
}
