import { Text } from 'ink';
import type { ReactNode } from 'react';

import { masked, sliceWithin } from '../text-edit.ts';
import type { TextEdit } from '../text-edit.ts';

/**
 * One row of `width` cells over `edit`, its cursor inverse and kept in
 * view; `placeholder` dim while the value is empty, and each character
 * as `mask` where one is given. It takes no keys: `textInputKeys` does.
 */
export function TextInput({
	edit,
	width,
	placeholder = '',
	mask,
}: {
	readonly edit: TextEdit;
	readonly width: number;
	readonly placeholder?: string;
	readonly mask?: string;
}): ReactNode {
	const hinted = edit.value === '' && placeholder !== '';
	const drawn = mask === undefined ? edit : masked(edit, mask);
	const { before, at, after } = sliceWithin(
		hinted ? { value: placeholder, cursor: 0 } : drawn,
		width,
	);
	return (
		<Text wrap='truncate-end'>
			{before}
			<Text inverse>{at}</Text>
			<Text dimColor={hinted}>{after}</Text>
		</Text>
	);
}
