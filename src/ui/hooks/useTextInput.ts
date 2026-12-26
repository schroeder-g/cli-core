import { useState } from 'react';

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
import { useKeyed } from './useKeyed.ts';

/** What a text input calls as it is submitted and cancelled. */
export interface TextInputHandlers {
	/**
	 * Enter, with the value as it stands. The edit is left as it is: an
	 * owner that wants the field empty again sets it.
	 */
	readonly onSubmit: (value: string) => void;
	/**
	 * Escape, whatever the value. Without it Escape clears a value, and
	 * an empty input lists no Escape, which leaves the key to its screen.
	 */
	readonly onCancel?: () => void;
}

export interface TextInputOptions extends TextInputHandlers {
	/** The value it opens with, the cursor after it. */
	readonly initial?: string;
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
				keep: true,
				act: () => {
					onCancel();
					return STOP;
				},
			},
		];
	return edit.value === ''
		? []
		: [
				{
					keys: ['esc'],
					does: 'clears',
					keep: true,
					act: () => textEditOf(''),
				},
			];
}

/**
 * A one-line text input's keys over its `TextEdit`: text typed or
 * pasted goes in at the cursor, ← → move it a cluster, home and end to
 * either end, backspace erases the cluster before it, and enter
 * submits, leaving the edit as it is and the rest of the burst unread.
 * A key that changes nothing answers the edit it was handed. Its
 * `typed` row takes every character, `?` among them, so a screen lists
 * its own character keys before it.
 */
export const textInputKeys =
	({ onSubmit, onCancel }: TextInputHandlers): KeyTable<TextEdit> =>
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
 * A text input's edit and its setter, driven by `textInputKeys` on a
 * screen that has no other keys; a screen with its own, a `?` list
 * among them, lifts that table with `keysOver`. `onSubmit` and
 * `onCancel` are called once the burst that held their key is read, so
 * an edit either sets, to clear the field, stands.
 */
export function useTextInput({
	initial = '',
	onSubmit,
	onCancel,
}: TextInputOptions): readonly [
	edit: TextEdit,
	set: (next: TextEdit) => void,
] {
	const [first] = useState(() => textEditOf(initial));
	return useKeyed(
		first,
		textInputKeys({
			onSubmit: value => queueMicrotask(() => onSubmit(value)),
			...(onCancel === undefined
				? {}
				: { onCancel: () => queueMicrotask(onCancel) }),
		}),
	);
}
