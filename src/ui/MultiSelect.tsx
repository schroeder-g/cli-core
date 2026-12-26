import type { ReactNode } from 'react';

import type {
	MultiSelecting,
	SelectOption,
} from './hooks/useSelect.ts';
import { Select } from './Select.tsx';

/**
 * Several options to choose among `options`, drawn as `Select` draws
 * them with each chosen one marked. `multiSelectKeys` moves `state`,
 * whose `refused` the screen says in its notice.
 */
export function MultiSelect<V = string>(props: {
	readonly options: readonly SelectOption<V>[];
	readonly state: MultiSelecting<V>;
	/** The rows it may take, as its keys were told; all by default. */
	readonly height?: number;
	/** The columns it may take, each row cut there; the edge by default. */
	readonly width?: number;
	/** What it says over no options; nothing by default. */
	readonly empty?: string;
}): ReactNode {
	return <Select {...props} />;
}
