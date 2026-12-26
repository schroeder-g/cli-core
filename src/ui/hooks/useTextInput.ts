import { STOP } from '../keys.ts';
import type { Binding, KeyTable } from '../keys.ts';
import {
	erased,
	movedBy,
	movedTo,
	textEditOf,
	typed,
} from '../text-edit.ts';
import type { TextEdit } from '../text-edit.ts';
import type { Help } from './useHelp.ts';
import { useKeyed } from './useKeyed.ts';

export interface TextInputKeys {
	/** Enter, with the value as it stands. */
	readonly onSubmit: (value: string) => void;
	/**
	 * Escape, whatever the value. Without it Escape clears a value, and
	 * an empty input lists no Escape, which leaves the key to its screen.
	 */
	readonly onCancel?: () => void;
}

export interface TextInputOptions extends TextInputKeys {
	/** The value it opens with, the cursor after it. */
	readonly initial?: string;
	/** The screen's ? list, which answers its keys first. */
	readonly help?: Help;
}

/** What Escape does to `edit`, where it does anything. */
function leaving(
	edit: TextEdit,
	onCancel: (() => void) | undefined,
): Binding<TextEdit>[] {
	if (onCancel !== undefined)
		return [
			{
				keys: ['esc'],
				does: 'cancels',
				act: () => {
					onCancel();
					return STOP;
				},
			},
		];
	return edit.value === ''
		? []
		: [{ keys: ['esc'], does: 'clears', act: () => textEditOf('') }];
}

/**
 * A one-line text input's keys over its `TextEdit`: text typed or
 * pasted goes in at the cursor, ← → move it a cluster, home and end to
 * either end, backspace erases the cluster before it, and enter
 * submits, leaving the rest of the burst unread. A key that changes
 * nothing answers the edit it was handed.
 */
export const textInputKeys =
	({ onSubmit, onCancel }: TextInputKeys): KeyTable<TextEdit> =>
	edit => [
		{
			keys: ['typed'],
			does: 'writes',
			rank: 1,
			act: (now, press) =>
				'text' in press ? typed(now, press.text) : now,
		},
		{
			keys: ['left', 'right'],
			does: 'move',
			explains: 'moves the cursor',
			rank: 2,
			act: (now, press) =>
				movedBy(now, 'key' in press && press.key === 'left' ? -1 : 1),
		},
		{
			keys: ['home', 'end'],
			does: 'jump',
			explains: 'moves the cursor to the start, to the end',
			shown: 'help',
			act: (now, press) =>
				movedTo(
					now,
					'key' in press && press.key === 'home' ? 0 : Infinity,
				),
		},
		{
			keys: ['backspace'],
			does: 'deletes',
			explains: 'deletes the character before the cursor',
			shown: 'help',
			act: erased,
		},
		{
			keys: ['enter'],
			does: 'submits',
			keep: true,
			act: now => {
				onSubmit(now.value);
				return STOP;
			},
		},
		...leaving(edit, onCancel),
	];

/**
 * A text input's edit, driven by `textInputKeys` on a screen that has
 * no other keys; a screen with its own lifts that table with
 * `keysOver`.
 */
export function useTextInput({
	initial = '',
	help,
	...keys
}: TextInputOptions): readonly [
	edit: TextEdit,
	set: (next: TextEdit) => void,
] {
	return useKeyed(textEditOf(initial), textInputKeys(keys), { help });
}
