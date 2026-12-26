import { Text } from 'ink';
import type { ReactNode } from 'react';

import { useTheme } from '../theme.tsx';

/** A line the screen says once: a warning, or what a key just did. */
export function Notice({
	text,
	tone = 'warning',
}: {
	readonly text: string | undefined;
	readonly tone?: 'warning' | 'info';
}): ReactNode {
	const { warning, accent } = useTheme();
	if (text === undefined || text === '') return null;
	return (
		<Text
			color={tone === 'warning' ? warning : accent}
			wrap='truncate-end'
		>
			{text}
		</Text>
	);
}
