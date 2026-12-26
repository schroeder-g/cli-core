import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { fuzzyKept } from './fuzzy.ts';
import { PickView } from './PickView.tsx';
import type { PickViewProps } from './PickView.tsx';

/**
 * A pick view whose query keeps the rows holding its characters in
 * order, best match first, the matched characters marked; a `keptBy`
 * of the program's own judges in its place.
 */
export function FuzzyPicker(props: PickViewProps): ReactNode {
	const { rows, keptBy } = props;
	const fuzzy = useMemo(() => fuzzyKept(rows), [rows]);
	return (
		<PickView
			{...props}
			keptBy={keptBy ?? fuzzy}
		/>
	);
}
