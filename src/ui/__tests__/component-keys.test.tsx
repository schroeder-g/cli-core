import { describe, expect, test } from 'bun:test';

import {
	dialogKeys,
	dispatchKeys,
	helpOf,
	KEY_NAMES,
	multiSelecting,
	multiSelectKeys,
	scrollKeys,
	selecting,
	selectKeys,
	tabsKeys,
	textEditOf,
	textInputKeys,
	treeKeys,
	treeStateOf,
	wizardKeys,
	wizardOf,
	wizardStep,
} from '../index.ts';
import type {
	Binding,
	KeyPress,
	KeyTable,
	Scroll,
	SelectOption,
	TreeNode,
} from '../index.ts';

/**
 * A table and the state a sweep starts it from, the state's type set
 * aside.
 */
interface Swept {
	/** Every key of every state reached that no hint and no ? row names. */
	readonly unnamed: () => string[];
}

interface Answers {
	readonly name: string;
	readonly mode: string;
}

/**
 * How a label a binding writes for itself spells a key, where it is not
 * the key's own name.
 */
const WRITTEN: Readonly<Record<string, string>> = {
	pageup: 'PgUp',
	pagedown: 'PgDn',
};

/**
 * Every key a sweep presses: each named key, and characters a table may
 * bind or type.
 */
const PRESSES: readonly KeyPress[] = [
	...KEY_NAMES.map(key => ({ key })),
	...['a', 'g', 'G', 'j', 'k', 'q', '?', ' '].map(text => ({ text })),
];

/** The presses deep a sweep goes from its first state. */
const DEPTH = 3;

const ROWS = 30;

const HEIGHT = 5;

const OPTIONS: readonly SelectOption[] = [
	{ value: 'a', label: 'Apple' },
	{ value: 'b', label: 'Banana', disabled: true },
	{ value: 'c', label: 'Cherry' },
	{ value: 'd', label: 'Damson' },
	{ value: 'e', label: 'Elder' },
	{ value: 'f', label: 'Fig' },
	{ value: 'g', label: 'Grape' },
];

const DISABLED: readonly SelectOption[] = OPTIONS.map(option => ({
	...option,
	disabled: true,
}));

const NODES: readonly TreeNode[] = [
	{
		id: 'src',
		label: 'src',
		children: [
			{
				id: 'ui',
				label: 'ui',
				children: [{ id: 'keys', label: 'keys.ts' }],
			},
			{ id: 'main', label: 'main.ts' },
		],
	},
	{ id: 'docs', label: 'docs', children: [] },
	{ id: 'readme', label: 'README.md' },
];

const step = wizardStep<Answers>();

const STEPS = [
	step({
		id: 'name',
		title: 'Name',
		open: ({ answer }) => textEditOf(answer ?? ''),
		keys: ({ next }) => textInputKeys({ onSubmit: next }),
		render: () => null,
	}),
	step({
		id: 'mode',
		title: 'Mode',
		open: () => selecting(OPTIONS),
		keys: ({ next }) =>
			selectKeys(OPTIONS, { onPick: next, height: HEIGHT }),
		render: () => null,
	}),
];

const noop = (): void => {};

/** A state as text, two states that hold the same reading the same. */
const written = (state: unknown): string =>
	JSON.stringify(state, (_, value: unknown) =>
		value instanceof Set ? [...value].map(String).toSorted() : value,
	);

/**
 * The keys `bindings` take that their ? list names on no row. The list
 * holds every row the hint line does. A label the table derives spells
 * each key of its binding, so only a label a binding writes is read.
 */
function unnamedIn<S>(bindings: readonly Binding<S>[]): string[] {
	const rows = helpOf(bindings);
	const named = new Set(
		bindings
			.filter(binding => binding.shown !== 'never')
			.flatMap(({ keys, label }, at) => {
				const words = rows[at]?.[0].split(' ');
				if (words === undefined) return [];
				return label === undefined
					? keys
					: keys.filter(key => words.includes(WRITTEN[key] ?? key));
			}),
	);
	return bindings
		.flatMap(binding => binding.keys)
		.filter(key => !named.has(key));
}

/**
 * A sweep of `table` from `start`, through every press, `DEPTH` presses
 * deep, a state counted once however it is reached; nothing caps it,
 * the presses and the depth bounding the states.
 */
const swept = <S,>(table: KeyTable<S>, start: S): Swept => ({
	unnamed: () => {
		const reached = new Map<string, S>([[written(start), start]]);
		let edge: readonly S[] = [start];
		for (let depth = 0; depth < DEPTH; depth += 1) {
			const next: S[] = [];
			for (const state of edge)
				for (const press of PRESSES) {
					const after = dispatchKeys(table, state, [press]).state;
					const text = written(after);
					if (reached.has(text)) continue;
					reached.set(text, after);
					next.push(after);
				}
			edge = next;
		}
		return [
			...new Set(
				[...reached.values()].flatMap(state => unnamedIn(table(state))),
			),
		];
	},
});

/**
 * Every key table the components export. `FuzzyPicker` exports none and
 * is not swept: it reads its own keys, as the `PickView` it is does.
 */
const TABLES: readonly (readonly [name: string, swept: Swept])[] = [
	[
		'a text input',
		swept(textInputKeys({ onSubmit: noop }), textEditOf('')),
	],
	[
		'a text input that cancels',
		swept(
			textInputKeys({ onSubmit: noop, onCancel: noop }),
			textEditOf('some'),
		),
	],
	[
		'a dialog',
		swept(
			dialogKeys<number>({
				onConfirm: now => now + 1,
				onCancel: now => now,
			}),
			0,
		),
	],
	['tabs', swept(tabsKeys(3), 0)],
	['a scroll box', swept<Scroll>(scrollKeys(ROWS, HEIGHT), { top: 0 })],
	[
		'a pointed scroll box',
		swept<Scroll>(scrollKeys(ROWS, HEIGHT), { top: 0, at: 0 }),
	],
	[
		'a select',
		swept(
			selectKeys(OPTIONS, {
				onPick: noop,
				onCancel: noop,
				height: HEIGHT,
			}),
			selecting(OPTIONS),
		),
	],
	[
		'a select of disabled options',
		swept(
			selectKeys(DISABLED, { onPick: noop, onCancel: noop }),
			selecting(DISABLED),
		),
	],
	[
		'a multi-select',
		swept(
			multiSelectKeys(OPTIONS, {
				least: 1,
				most: 2,
				onSubmit: noop,
				onCancel: noop,
				height: HEIGHT,
			}),
			multiSelecting(OPTIONS),
		),
	],
	[
		'a tree select',
		swept(
			treeKeys(NODES, { onPick: noop, onCancel: noop, height: 3 }),
			treeStateOf(),
		),
	],
	[
		'a tree select that picks leaves',
		swept(
			treeKeys(NODES, { onPick: noop, pick: 'leaves' }),
			treeStateOf({ open: ['src'] }),
		),
	],
	[
		'a wizard',
		swept(
			wizardKeys(STEPS, { onDone: noop, onCancel: noop }),
			wizardOf(STEPS),
		),
	],
];

describe('every component names its keys', () => {
	test.each(TABLES)('%s', (_, table) => {
		expect(table.unnamed()).toEqual([]);
	});

	test('a key no hint names is found', () => {
		const silent: KeyTable<number> = () => [
			{ keys: ['up', 'down'], does: 'moves', act: now => now + 1 },
			{ keys: ['x'], does: 'hides', shown: 'never', act: now => now },
			{
				keys: ['pageup'],
				label: 'top',
				does: 'jumps',
				act: now => now,
			},
		];

		expect(swept(silent, 0).unnamed()).toEqual(['x', 'pageup']);
	});
});
