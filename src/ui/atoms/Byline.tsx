import { Text } from 'ink';
import type { ReactNode } from 'react';

import { visibleText } from '../../core/text.ts';
import { useTheme } from '../theme.tsx';
import { OneRow } from './OneRow.tsx';

/**
 * Facts about one thing on a dim row, the theme's separator between
 * them, cut at `width` or else at the edge. An empty part is left out,
 * and a hidden character in one, a newline say, is escaped.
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
		<OneRow width={width}>
			<Text
				dimColor
				wrap='truncate-end'
			>
				{parts
					.filter(part => part !== '')
					.map(part => visibleText(part))
					.join(separator)}
			</Text>
		</OneRow>
	);
}
