import { Box } from 'ink';
import { memo, useCallback } from 'react';
import type { ReactNode } from 'react';

import { ListItem } from './atoms/ListItem.tsx';
import { pointedOf } from './hooks/useSelect.ts';
import type { Selecting, SelectOption } from './hooks/useSelect.ts';
import { ScrollBox } from './molecules/ScrollBox.tsx';

// A move changes the row function, so each shown row is asked for
// again; the memo keeps the render to the rows that changed.
const Option = memo(ListItem);

// An option's index names it: options are added at the end or not at
// all while a select is open.
const keyOf = (index: number): number => index;

/**
 * One option to pick among `options`, each on a row: the pointed one
 * under the pointer, a disabled one dim. More options than `height`
 * rows scroll, the pointed one kept in view. `selectKeys` moves
 * `state`. Over a state that holds `chosen`, each chosen option is
 * marked, which is how `MultiSelect` draws.
 */
export function Select<V = string>({
	options,
	state,
	height = Math.max(1, options.length),
	width,
	empty,
}: {
	readonly options: readonly SelectOption<V>[];
	readonly state: Selecting & { readonly chosen?: ReadonlySet<V> };
	/** The rows it may take, as its keys were told; all by default. */
	readonly height?: number;
	/** The columns it may take, each row cut there; the edge by default. */
	readonly width?: number;
	/** What it says over no options; nothing by default. */
	readonly empty?: string;
}): ReactNode {
	const { top, chosen } = state;
	const at = pointedOf(options, state);
	const rowOf = useCallback(
		(index: number): ReactNode => {
			const option = options[index];
			if (option === undefined) return null;
			const { value, label, description, disabled = false } = option;
			return (
				<Option
					label={label}
					pointed={index === at}
					disabled={disabled}
					{...(chosen === undefined
						? {}
						: { selected: chosen.has(value) })}
					{...(description === undefined ? {} : { description })}
				/>
			);
		},
		[options, at, chosen],
	);
	const box = (
		<ScrollBox
			count={options.length}
			height={height}
			scroll={at === undefined ? { top } : { top, at }}
			rowOf={rowOf}
			keyOf={keyOf}
			{...(empty === undefined ? {} : { empty })}
		/>
	);
	return width === undefined ? (
		box
	) : (
		<Box
			width={width}
			flexShrink={0}
			flexDirection='column'
		>
			{box}
		</Box>
	);
}
