import { Text } from 'ink';
import type { ReactNode } from 'react';

import { OneLine } from '../atoms/OneLine.tsx';

/** `query <text>`, with an inverse cursor after it while it is typed. */
export function QueryLine({
	query,
	typing = true,
}: {
	readonly query: string;
	readonly typing?: boolean;
}): ReactNode {
	return (
		<OneLine>
			<Text dimColor>query </Text>
			<Text>{query}</Text>
			{typing ? <Text inverse> </Text> : null}
		</OneLine>
	);
}
