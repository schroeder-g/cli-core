import { multiSelecting, selecting } from '../hooks/useSelect.ts';
import type { SelectOption } from '../hooks/useSelect.ts';
import { MultiSelect } from '../MultiSelect.tsx';
import { Select } from '../Select.tsx';
import type { Scenes } from './in-color.tsx';

const OPTIONS: readonly SelectOption[] = [
	{ value: 'a', label: 'Apple' },
	{ value: 'b', label: 'Banana', disabled: true },
	{ value: 'c', label: 'Cherry' },
];

/** What the selects draw in a colour or dim. */
export const SCENES = {
	selects: {
		select: () => (
			<Select
				options={OPTIONS}
				state={selecting(OPTIONS)}
			/>
		),
		'multi-select': () => (
			<MultiSelect
				options={OPTIONS}
				state={multiSelecting(OPTIONS, ['c'])}
			/>
		),
	},
} satisfies Scenes;
