import type { ReactNode } from 'react';

import { Hints } from '../atoms/Hints.tsx';
import { Pane } from '../atoms/Pane.tsx';
import { Title } from '../atoms/Title.tsx';
import type { Hint } from '../hints.ts';
import { STOP } from '../keys.ts';
import type { KeyTable } from '../keys.ts';

/**
 * A dialog's keys: enter confirms and esc cancels, hinted as `confirms`
 * and `cancels` say. Either drops the rest of its write, so one write
 * answers the dialog once.
 */
export function dialogKeys<S>({
	onConfirm,
	onCancel,
	confirms = 'confirms',
	cancels = 'cancels',
}: {
	readonly onConfirm: () => void;
	readonly onCancel: () => void;
	readonly confirms?: string;
	readonly cancels?: string;
}): KeyTable<S> {
	return () => [
		{
			keys: ['enter'],
			does: confirms,
			act: () => {
				onConfirm();
				return STOP;
			},
		},
		{
			keys: ['esc'],
			does: cancels,
			act: () => {
				onCancel();
				return STOP;
			},
		},
	];
}

/** A framed question: its title, `children`, and the keys that answer. */
export function Dialog({
	title,
	children,
	hints,
}: {
	readonly title: string;
	readonly children: ReactNode;
	readonly hints: readonly Hint[];
}): ReactNode {
	return (
		<Pane>
			<Title name={title} />
			{children}
			<Hints hints={hints} />
		</Pane>
	);
}
