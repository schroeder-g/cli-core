import type { Key } from 'ink';

import { isControl } from '../core/text.ts';
import { hintsFitting } from './hints.ts';
import type { Hint } from './hints.ts';
import type { Help } from './hooks/useHelp.ts';
import { pressesOf } from './presses.ts';

/** Every key a screen names, apart from the text it types. */
export const KEY_NAMES = [
	'up',
	'down',
	'left',
	'right',
	'enter',
	'esc',
	'backspace',
	'tab',
	'pageup',
	'pagedown',
	'home',
	'end',
] as const;

/** The binding key that takes any text no binding before it names. */
const TYPED = 'typed';

/** What a binding answers to leave the rest of the burst unread. */
export const STOP: unique symbol = Symbol('STOP');

/**
 * What a binding answers to hold the rest of the burst until the next
 * render.
 */
export const WAIT: unique symbol = Symbol('WAIT');

/** Ink's flags, in the order they are read, for the keys they name. */
const FLAGGED: readonly (readonly [keyof Key, KeyName])[] = [
	['upArrow', 'up'],
	['downArrow', 'down'],
	['leftArrow', 'left'],
	['rightArrow', 'right'],
	['escape', 'esc'],
	['backspace', 'backspace'],
	['delete', 'backspace'],
	['pageUp', 'pageup'],
	['pageDown', 'pagedown'],
	['home', 'home'],
	['end', 'end'],
];

const LABELS: Readonly<Record<string, string>> = {
	up: '↑',
	down: '↓',
	left: '←',
	right: '→',
	' ': 'space',
	[TYPED]: 'type',
};

const PAIRS: readonly (readonly [string, string, string])[] = [
	['up', 'down', '↑↓'],
	['left', 'right', '←→'],
];

export type KeyName = (typeof KEY_NAMES)[number];

/** A key as a screen reads it: one it names, or one character typed. */
export type KeyPress =
	| { readonly key: KeyName }
	| { readonly text: string };

/** One row of a screen's key table: what it does, its hint and its help. */
export interface Binding<S> {
	/** The key names and characters it takes, `typed` for any text. */
	readonly keys: readonly (KeyName | typeof TYPED | (string & {}))[];
	/** How the hint names its keys; by default each, arrows paired. */
	readonly label?: string;
	/** What the hint line says it does. */
	readonly does: string;
	/** What the ? list says it does, `does` by default. */
	readonly explains?: string;
	/**
	 * Where it is named: the hint line and the ? list (`line`), the list
	 * alone, or neither.
	 */
	readonly shown?: 'line' | 'help' | 'never';
	/** Which a narrow hint line keeps first, lowest first; 0 by default. */
	readonly rank?: number;
	/** Kept on a hint line however narrow. */
	readonly keep?: boolean;
	readonly act: (
		state: S,
		press: KeyPress,
	) => S | typeof STOP | typeof WAIT;
}

/**
 * A screen's bindings for the state it is in, the first naming a key
 * taking it.
 */
export type KeyTable<S> = (state: S) => readonly Binding<S>[];

export interface Dispatched<S> {
	/** The state the presses before a STOP or a WAIT left. */
	readonly state: S;
	readonly stopped: boolean;
	/** The press that waited and every press after it. */
	readonly held: readonly KeyPress[];
}

function keyPressOf(input: string, key: Key): KeyPress[] {
	const flagged = FLAGGED.find(([flag]) => key[flag] === true);
	if (flagged !== undefined) return [{ key: flagged[1] }];
	if (key.ctrl || key.meta) return [];
	if (key.return) return [{ key: 'enter' }];
	if (key.tab) return [{ key: 'tab' }];
	return Array.from(input).length === 1 && !isControl(input)
		? [{ text: input }]
		: [];
}

/**
 * One Ink event as the keys pressed, each as `pressesOf` splits a run;
 * a ctrl or meta chord, a control and an escape Ink names no key for,
 * F5's empty input among them, answer none.
 */
export const keyPressesOf = (input: string, key: Key): KeyPress[] =>
	pressesOf(input, key).flatMap(([one, alone]) =>
		keyPressOf(one, alone),
	);

const names = (press: KeyPress): readonly string[] =>
	'key' in press ? [press.key] : [press.text, TYPED];

const binds = <S>(binding: Binding<S>, press: KeyPress): boolean =>
	names(press).some(name => binding.keys.includes(name));

/**
 * Reduces `presses` through `table`, press by press, stopping at a STOP
 * or a WAIT.
 */
export function dispatchKeys<S>(
	table: KeyTable<S>,
	state: S,
	presses: readonly KeyPress[],
): Dispatched<S> {
	let now = state;
	for (const [at, press] of presses.entries()) {
		const binding = table(now).find(each => binds(each, press));
		if (binding === undefined) continue;
		const next = binding.act(now, press);
		if (next === STOP) return { state: now, stopped: true, held: [] };
		if (next === WAIT)
			return { state: now, stopped: false, held: presses.slice(at) };
		now = next;
	}
	return { state: now, stopped: false, held: [] };
}

/**
 * A component's table as rows of the screen holding it: each binding
 * acts on the part `get` reads and answers the state `set` puts it back
 * in, the state as it is where the part is the one it read, a STOP or a
 * WAIT as it is.
 *
 * A screen lists them before its own,
 * `...keysOver(table, (now: Screen) => now.part, set)(state)`, the
 * getter's parameter typed, since nothing else there names the screen's
 * state. The component takes a key both name, and every character where
 * it binds `typed`; the screen's own row for such a key still shows, so
 * the screen sets its `shown` to `never` in the states the component
 * takes the key.
 */
export const keysOver =
	<S, C>(
		table: KeyTable<C>,
		get: (state: S) => C,
		set: (state: S, part: C) => S,
	): KeyTable<S> =>
	state =>
		table(get(state)).map(({ act, ...named }) => ({
			...named,
			act: (now, press) => {
				const part = get(now);
				const next = act(part, press);
				if (next === STOP) return STOP;
				if (next === WAIT) return WAIT;
				return Object.is(next, part) ? now : set(now, next);
			},
		}));

function labelOf<S>({ keys, label }: Binding<S>): string {
	if (label !== undefined) return label;
	const paired = new Map<string, string>();
	const dropped = new Set<string>();
	for (const [first, second, both] of PAIRS)
		if (keys.includes(first) && keys.includes(second)) {
			const [lead, rest] =
				keys.indexOf(first) < keys.indexOf(second)
					? [first, second]
					: [second, first];
			paired.set(lead, both);
			dropped.add(rest);
		}
	return keys
		.filter(key => !dropped.has(key))
		.map(key => paired.get(key) ?? LABELS[key] ?? key)
		.join(' ');
}

const shownOf = <S>(binding: Binding<S>) => binding.shown ?? 'line';

/** The hint line of a table's bindings, in their order. */
export const hintsOf = <S>(bindings: readonly Binding<S>[]): Hint[] =>
	bindings
		.filter(binding => shownOf(binding) === 'line')
		.map(binding => [labelOf(binding), binding.does]);

/** The ? list of a table's bindings, each as it explains itself. */
export const helpOf = <S>(bindings: readonly Binding<S>[]): Hint[] =>
	bindings
		.filter(binding => shownOf(binding) !== 'never')
		.map(binding => [
			labelOf(binding),
			binding.explains ?? binding.does,
		]);

/**
 * The hint line that fits `columns`: the kept bindings, then the rest
 * by rank, in the table's order, ending `…` where some were left off
 * and the `…` fits.
 */
export function hintsWithin<S>(
	bindings: readonly Binding<S>[],
	columns: number,
): Hint[] {
	const lined = bindings.filter(binding => shownOf(binding) === 'line');
	const ranked = lined
		.filter(binding => binding.keep !== true)
		.toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
	return hintsFitting(
		lined,
		ranked,
		binding => [labelOf(binding), binding.does],
		columns,
	);
}

/** `?` as a table row: toggles `help`'s list, kept on any hint line. */
export const listsKeys = <S>(help: Help): Binding<S> => ({
	keys: ['?'],
	does: 'lists the keys',
	keep: true,
	act: state => {
		help.toggle();
		return state;
	},
});
