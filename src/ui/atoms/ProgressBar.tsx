import { Text } from 'ink';
import type { ReactNode } from 'react';

import { cellsOf, OneRow } from './OneRow.tsx';

const FILLED = '█';

const EMPTY = '░';

/** What makes up for a product that floating point leaves just short. */
const SLACK = 1e-9;

/**
 * A bar `width` cells wide, `ratio` of them filled, rounded down. A
 * ratio outside 0 to 1 is clamped, and one that is no number fills
 * none. A bar wider than its parent is cut with `…`.
 */
export function ProgressBar({
	ratio,
	width,
}: {
	readonly ratio: number;
	readonly width: number;
}): ReactNode {
	const cells = cellsOf(width);
	const share = ratio > 0 ? Math.min(ratio, 1) : 0;
	const filled = Math.floor(share * cells + SLACK);
	return (
		<OneRow width={cells}>
			<Text wrap='truncate-end'>
				{FILLED.repeat(filled) + EMPTY.repeat(cells - filled)}
			</Text>
		</OneRow>
	);
}
