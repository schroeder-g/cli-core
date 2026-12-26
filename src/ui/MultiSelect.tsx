import { memo, useCallback } from 'react';
import type { ReactNode } from 'react';

import { ListItem } from './atoms/ListItem.tsx';
import type {
	MultiSelecting,
	SelectOption,
} from './hooks/useSelect.ts';
import { ScrollBox } from './molecules/ScrollBox.tsx';

// A move or a toggle changes the row function, so each shown row is
// asked for again; the memo keeps the render to the rows that changed.
const Option = memo(ListItem);

// Options are neither added nor removed while a select is open, so an
// option's index names it.
const keyOf = (index: number): number => index;

/**
 * Several options to choose among `options`, each on a row: a chosen
 * one marked, the pointed one under the pointer, a disabled one dim.
 * More options than `height` rows scroll, the pointed one kept in view
 * by `multiSelectKeys`, which moves `state`.
 */
export function MultiSelect<V>({
	options,
	state,
	height = options.length,
	width,
}: {
	readonly options: readonly SelectOption<V>[];
	readonly state: MultiSelecting<V>;
	/**
	 * The rows it may take, as `multiSelectKeys` was told; all by
	 * default.
	 */
	readonly height?: number;
	/** Where each row is cut; the edge by default. */
	readonly width?: number;
}): ReactNode {
	const { at, chosen } = state;
	const rowOf = useCallback(
		(index: number): ReactNode => {
			const option = options[index];
			if (option === undefined) return null;
			const { value, label, description, disabled = false } = option;
			return (
				<Option
					label={label}
					pointed={index === at}
					selected={chosen.has(value)}
					disabled={disabled}
					{...(description === undefined ? {} : { description })}
					{...(width === undefined ? {} : { width })}
				/>
			);
		},
		[options, at, chosen, width],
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
