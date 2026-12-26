import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

import { useTheme } from '../theme.tsx';

/**
 * Facts about one thing on a dim row, the theme's separator between
 * them, cut at `width` or else at the edge.
 */
export function Byline({
	parts,
	width,
}: {
	readonly parts: readonly string[];
	readonly width?: number;
}): ReactNode {
	const { separator } = useTheme();
	return (
		<Box {...(width === undefined ? {} : { width, flexShrink: 0 })}>
			<Text
				dimColor
				wrap='truncate-end'
			>
				{parts.join(separator)}
			</Text>
		</Box>
	);
}
