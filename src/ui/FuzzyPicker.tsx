import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { fuzzyKept } from './fuzzy.ts';
import { PickView } from './PickView.tsx';
import type { PickViewProps } from './PickView.tsx';

export interface FuzzyPickerProps extends PickViewProps {
	/**
	 * The words `query` keeps; by default `fuzzyKept(rows)`: those whose
	 * first cell holds the query's characters in order, case aside, best
	 * match first. The word and the other cells are not searched.
	 */
	readonly keptBy?: NonNullable<PickViewProps['keptBy']>;
}

/**
 * A pick view whose query keeps the rows whose first cell holds its
 * characters in order, best match first, the matched characters
 * marked. Only the first cell is searched, where `PickView` searches
 * the word and every cell; a `keptBy` of the program's own judges in
 * its place.
 */
export function FuzzyPicker(props: FuzzyPickerProps): ReactNode {
	const { rows, keptBy } = props;
	const judged = useMemo(
		() => keptBy ?? fuzzyKept(rows),
		[keptBy, rows],
	);
	return (
		<PickView
			{...props}
			keptBy={judged}
		/>
	);
}
