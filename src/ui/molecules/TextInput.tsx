import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

import { masked, sliceWithin } from '../text-edit.ts';
import type { TextEdit } from '../text-edit.ts';

/**
 * One row of `width` cells over `edit`, its cursor inverse and kept in
 * view while it is `typing`; `placeholder` dim while the value is
 * empty, and each character as `mask` where one is given. It takes no
 * keys: `textInputKeys` does.
 */
export function TextInput({
	edit,
	width,
	placeholder = '',
	mask,
	typing = true,
}: {
	readonly edit: TextEdit;
	readonly width: number;
	readonly placeholder?: string;
	readonly mask?: string;
	/** Whether it takes the keys; without it no cursor is drawn. */
	readonly typing?: boolean;
}): ReactNode {
	const cells = width >= 1 ? Math.floor(width) : 0;
	const hinted = edit.value === '' && placeholder !== '';
	const drawn = mask === undefined ? edit : masked(edit, mask);
	const { before, at, after } = sliceWithin(
		hinted ? { value: placeholder, cursor: 0 } : drawn,
		cells,
	);
	return (
		<Box
			width={cells}
			flexShrink={0}
		>
			<Text wrap='truncate-end'>
				{before}
				<Text
					inverse={typing}
					dimColor={hinted && !typing}
				>
					{at}
				</Text>
				<Text dimColor={hinted}>{after}</Text>
			</Text>
		</Box>
	);
}
