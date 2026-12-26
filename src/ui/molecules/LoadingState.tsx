import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

import { Spinner } from '../atoms/Spinner.tsx';

/**
 * A spinner and what it waits on, on one row, then the whole seconds of
 * `elapsed`, in milliseconds. A narrow row cuts the label.
 */
export function LoadingState({
	label,
	elapsed,
}: {
	readonly label: string;
	readonly elapsed?: number;
}): ReactNode {
	return (
		<Box>
			<Box flexShrink={0}>
				<Spinner />
				<Text> </Text>
			</Box>
			<Text wrap='truncate-end'>{label}</Text>
			{elapsed === undefined ? null : (
				<Box flexShrink={0}>
					<Text dimColor>{` ${Math.floor(elapsed / 1000)}s`}</Text>
				</Box>
			)}
		</Box>
	);
}
