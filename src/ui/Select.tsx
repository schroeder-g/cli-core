import { memo, useCallback } from 'react';
import type { ReactNode } from 'react';

import { ListItem } from './atoms/ListItem.tsx';
import type { Selecting, SelectOption } from './hooks/useSelect.ts';
import { ScrollBox } from './molecules/ScrollBox.tsx';

// A move changes the row function, so each shown row is asked for
// again; the memo keeps the render to the two rows the pointer left
// and reached.
const Option = memo(ListItem);

// Options are neither added nor removed while a select is open, so an
// option's index names it.
const keyOf = (index: number): number => index;

/**
 * One option to pick among `options`, each on a row: the pointed one
 * under the pointer, a disabled one dim. More options than `height`
 * rows scroll, the pointed one kept in view by `selectKeys`, which
 * moves `state`.
 */
export function Select<V>({
	options,
	state,
	height = options.length,
	width,
}: {
	readonly options: readonly SelectOption<V>[];
	readonly state: Selecting;
	/** The rows it may take, as `selectKeys` was told; all by default. */
	readonly height?: number;
	/** Where each row is cut; the edge by default. */
	readonly width?: number;
}): ReactNode {
	const { at } = state;
	const rowOf = useCallback(
		(index: number): ReactNode => {
			const option = options[index];
			if (option === undefined) return null;
			const { label, description, disabled = false } = option;
			return (
				<Option
					label={label}
					pointed={index === at}
					disabled={disabled}
					{...(description === undefined ? {} : { description })}
					{...(width === undefined ? {} : { width })}
				/>
			);
		},
		[options, at, width],
	);
	return (
		<ScrollBox
			count={options.length}
			height={height}
			scroll={state}
			rowOf={rowOf}
			keyOf={keyOf}
		/>
	);
}
