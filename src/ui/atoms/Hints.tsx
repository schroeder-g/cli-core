import { Text } from 'ink';
import type { ReactNode } from 'react';

import { hintLine } from '../hints.ts';
import type { Hint } from '../hints.ts';

/** A screen's last line: each key and what it does, dim. */
export function Hints({
	hints,
}: {
	readonly hints: readonly Hint[];
}): ReactNode {
	return (
		<Text
			dimColor
			wrap='truncate-end'
		>
			{hintLine(hints)}
		</Text>
	);
}
