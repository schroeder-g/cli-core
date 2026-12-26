import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

import { OneLine } from '../atoms/OneLine.tsx';
import { Spinner } from '../atoms/Spinner.tsx';

/**
 * A spinner and what it waits on, on one row, then the whole seconds of
 * `elapsed`. `elapsed` is in milliseconds and drawn as handed: the
 * caller moves it on. The spinner turns unless `animate` is `false`. A
 * narrow row cuts the label.
 */
export function LoadingState({
	label,
	elapsed,
	animate,
}: {
	readonly label: string;
	readonly elapsed?: number;
	readonly animate?: boolean;
}): ReactNode {
	return (
		<OneLine>
			<Box flexShrink={0}>
				<Spinner animate={animate} />
				<Text> </Text>
			</Box>
			<Text wrap='truncate-end'>{label.replace(/[\r\n]+/g, ' ')}</Text>
			{elapsed === undefined ? null : (
				<Box flexShrink={0}>
					<Text dimColor>
						{` ${Math.max(0, Math.floor(elapsed / 1000)) || 0}s`}
					</Text>
				</Box>
			)}
		</OneLine>
	);
}
