import type { ReactNode } from 'react';

import { Hints } from '../atoms/Hints.tsx';
import { Pane } from '../atoms/Pane.tsx';
import { Title } from '../atoms/Title.tsx';
import type { Hint } from '../hints.ts';
import type { Binding, KeyTable } from '../keys.ts';

/**
 * A dialog's keys: enter confirms and esc cancels, hinted as `confirms`
 * and `cancels` say, both kept on a narrow hint line. `onConfirm` and
 * `onCancel` answer as a binding's `act` does: the screen's next state,
 * which is how a screen holding the dialog in its state closes it, or
 * `STOP` where the screen ends. A screen's own setter would be undone
 * by the state the keys before it left. A dialog still up answers
 * again, so what takes time is started once.
 *
 * `S` comes from the callbacks: annotate their parameter, or write
 * `dialogKeys<Screen>`, to spread the keys into a screen's table.
 */
export function dialogKeys<S>({
	onConfirm,
	onCancel,
	confirms = 'confirms',
	cancels = 'cancels',
}: {
	readonly onConfirm: Binding<S>['act'];
	readonly onCancel: Binding<S>['act'];
	readonly confirms?: string;
	readonly cancels?: string;
}): KeyTable<S> {
	return () => [
		{ keys: ['enter'], does: confirms, keep: true, act: onConfirm },
		{ keys: ['esc'], does: cancels, keep: true, act: onCancel },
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
