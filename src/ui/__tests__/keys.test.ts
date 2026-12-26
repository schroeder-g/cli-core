import { describe, expect, mock, test } from 'bun:test';

import type { Key } from 'ink';

import { back, hintsFitting, hintWidth } from '../hints.ts';
import type { Hint } from '../hints.ts';
import type { Help } from '../hooks/useHelp.ts';
import {
	dispatchKeys,
	helpOf,
	hintsOf,
	hintsWithin,
	keyPressesOf,
	keysOver,
	listsKeys,
	STOP,
	WAIT,
} from '../keys.ts';
import type { Binding, KeyPress, KeyTable } from '../keys.ts';

/** A key event with no key named, as Ink reads plain text. */
const PLAIN: Key = {
	upArrow: false,
	downArrow: false,
	leftArrow: false,
	rightArrow: false,
	pageDown: false,
	pageUp: false,
	home: false,
	end: false,
	return: false,
	escape: false,
	ctrl: false,
	shift: false,
	tab: false,
	backspace: false,
	delete: false,
	meta: false,
	super: false,
	hyper: false,
	capsLock: false,
	numLock: false,
};

const ENTER: KeyPress = { key: 'enter' };

const ESC: KeyPress = { key: 'esc' };

const text = (typed: string): KeyPress => ({ text: typed });

describe('keyPressesOf', () => {
	test('reads a run sent in one write as a press per key, a carriage return as enter', () => {
		expect(keyPressesOf('jj\r', PLAIN)).toEqual([
			text('j'),
			text('j'),
			ENTER,
		]);
		expect(keyPressesOf('?q', PLAIN)).toEqual([text('?'), text('q')]);
	});

	test('names the keys Ink flags, a forward delete as backspace', () => {
		const named = (flag: keyof Key) =>
			keyPressesOf('', { ...PLAIN, [flag]: true });

		expect(
			[
				'upArrow',
				'downArrow',
				'leftArrow',
				'rightArrow',
				'return',
				'escape',
				'backspace',
				'delete',
				'tab',
				'pageUp',
				'pageDown',
				'home',
				'end',
			].map(flag => named(flag as keyof Key)),
		).toEqual(
			[
				'up',
				'down',
				'left',
				'right',
				'enter',
				'esc',
				'backspace',
				'backspace',
				'tab',
				'pageup',
				'pagedown',
				'home',
				'end',
			].map(key => [{ key } as KeyPress]),
		);
	});

	test('answers no press for a chord, an escape Ink names no key for, or a control', () => {
		expect(keyPressesOf('c', { ...PLAIN, ctrl: true })).toEqual([]);
		expect(keyPressesOf('jk', { ...PLAIN, meta: true })).toEqual([]);
		expect(keyPressesOf('', PLAIN)).toEqual([]);
		expect(keyPressesOf('[1;2q', PLAIN)).toEqual([]);
		expect(keyPressesOf('j\u0001k', PLAIN)).toEqual([
			text('j'),
			text('k'),
		]);
	});

	test('keeps a capital, a space and a character outside the basic plane as text', () => {
		expect(keyPressesOf('G 😀', PLAIN)).toEqual([
			text('G'),
			text(' '),
			text('😀'),
		]);
	});
});

interface Place {
	readonly at: number;
	readonly query: string;
	readonly typing: boolean;
}

const START: Place = { at: 0, query: '', typing: false };

/** A list of three rows, `/` typing a query that enter keeps. */
const listTable: KeyTable<Place> = place =>
	place.typing
		? [
				{
					keys: ['enter'],
					does: 'keeps the query',
					act: now => ({ ...now, typing: false }),
				},
				{
					keys: ['typed'],
					does: 'filters',
					act: (now, press) => ({
						...now,
						query: now.query + ('text' in press ? press.text : ''),
					}),
				},
			]
		: [
				{
					keys: ['down', 'j'],
					does: 'down',
					act: now => ({ ...now, at: Math.min(2, now.at + 1) }),
				},
				{
					keys: ['/'],
					does: 'filters',
					act: now => ({ ...now, typing: true }),
				},
				{ keys: ['q'], does: 'quits', act: () => STOP },
				{
					keys: ['enter'],
					does: 'opens',
					act: now => (now.query === 'wait' ? WAIT : now),
				},
			];

describe('dispatchKeys', () => {
	test('threads the state press by press, the table read again for each', () => {
		expect(
			dispatchKeys(listTable, START, [
				text('j'),
				text('/'),
				text('j'),
				text('q'),
				ENTER,
				text('j'),
			]),
		).toEqual({
			state: { at: 2, query: 'jq', typing: false },
			stopped: false,
			held: [],
		});
	});

	test('leaves the presses after a STOP unread, with the state before it', () => {
		expect(
			dispatchKeys(listTable, START, [text('j'), text('q'), text('j')]),
		).toEqual({
			state: { ...START, at: 1 },
			stopped: true,
			held: [],
		});
	});

	test('holds the press that WAITs and every press after it', () => {
		const waiting = { ...START, query: 'wait' };
		expect(
			dispatchKeys(listTable, waiting, [text('j'), ENTER, text('j')]),
		).toEqual({
			state: { ...waiting, at: 1 },
			stopped: false,
			held: [ENTER, text('j')],
		});
	});

	test('skips a press no binding names, and the first binding naming one takes it', () => {
		const first = mock(() => 'first');

		const table: KeyTable<string> = () => [
			{ keys: ['x'], does: 'x', act: first },
			{ keys: ['typed'], does: 'types', act: () => 'typed' },
		];

		expect(
			dispatchKeys(table, '', [{ key: 'tab' }, text('x')]),
		).toEqual({ state: 'first', stopped: false, held: [] });
		expect(first).toHaveBeenCalledTimes(1);
	});
});

interface Form {
	readonly name: string;
	readonly sent: number;
	readonly left: boolean;
}

const FORM: Form = { name: '', sent: 0, left: false };

/**
 * A text field: esc clears what it holds, and is not listed while
 * empty.
 */
const fieldTable: KeyTable<string> = value => [
	{
		keys: ['enter'],
		does: 'keeps the name',
		label: '⏎',
		explains: 'keeps the name typed',
		shown: 'help',
		rank: 2,
		keep: true,
		act: now => `${now}!`,
	},
	...(value === ''
		? []
		: [{ keys: ['esc'], does: 'clears', act: () => '' }]),
	{ keys: ['!'], does: 'stops', act: () => STOP },
	{ keys: ['~'], does: 'waits', act: () => WAIT },
	{
		keys: ['home'],
		does: 'to its start',
		shown: 'never',
		act: now => now,
	},
	{
		keys: ['typed'],
		does: 'types',
		act: (now: string, press: KeyPress) =>
			now + ('text' in press ? press.text : ''),
	},
];

/**
 * A screen holding the field, binding enter and esc itself as well,
 * each hidden while the field takes it.
 */
const formTable: KeyTable<Form> = form => [
	...keysOver(
		fieldTable,
		(now: Form) => now.name,
		(now, name) => ({ ...now, name }),
	)(form),
	{
		keys: ['enter'],
		does: 'sends',
		shown: 'never',
		act: now => ({ ...now, sent: now.sent + 1 }),
	},
	{
		keys: ['esc'],
		does: 'leaves',
		shown: form.name === '' ? 'line' : 'never',
		act: now => ({ ...now, left: true }),
	},
];

describe('keysOver', () => {
	test("a component's keys come before its screen's", () => {
		expect(dispatchKeys(formTable, FORM, [text('a'), ENTER])).toEqual({
			state: { name: 'a!', sent: 0, left: false },
			stopped: false,
			held: [],
		});
		expect(
			dispatchKeys(formTable, FORM, [text('a'), ESC, ESC]).state,
		).toEqual({ ...FORM, left: true });
	});

	test('acts on the state each press is handed, where the bindings are built once for a burst', () => {
		const bindings = formTable(FORM);
		expect(
			dispatchKeys(() => bindings, FORM, [ESC, text('a'), text('b')])
				.state,
		).toEqual({ name: 'ab', sent: 0, left: true });
	});

	test("answers the screen's state as it is where a component's key changes nothing", () => {
		expect(dispatchKeys(formTable, FORM, [{ key: 'home' }]).state).toBe(
			FORM,
		);
	});

	test("passes a component's STOP and WAIT through unchanged", () => {
		expect(
			dispatchKeys(formTable, FORM, [text('a'), text('!'), text('b')]),
		).toEqual({
			state: { ...FORM, name: 'a' },
			stopped: true,
			held: [],
		});
		expect(
			dispatchKeys(formTable, FORM, [text('a'), text('~'), text('b')]),
		).toEqual({
			state: { ...FORM, name: 'a' },
			stopped: false,
			held: [text('~'), text('b')],
		});
	});

	test("names the component's keys before its screen's, each binding as the component wrote it", () => {
		const composed = formTable({ ...FORM, name: 'a' });
		expect(hintsOf(composed)).toEqual([
			['esc', 'clears'],
			['!', 'stops'],
			['~', 'waits'],
			['type', 'types'],
		]);
		expect(hintsOf(formTable(FORM))).toEqual([
			['!', 'stops'],
			['~', 'waits'],
			['type', 'types'],
			['esc', 'leaves'],
		]);
		expect(helpOf(composed)[0]).toEqual(['⏎', 'keeps the name typed']);
		const { act: _, ...named } = composed[0]!;
		expect(named).toEqual({
			keys: ['enter'],
			does: 'keeps the name',
			label: '⏎',
			explains: 'keeps the name typed',
			shown: 'help',
			rank: 2,
			keep: true,
		});
	});
});

const keep = (state: number) => state;

const bound = (
	keys: Binding<number>['keys'],
	does: string,
	more: Partial<Binding<number>> = {},
): Binding<number> => ({ keys, does, act: keep, ...more });

describe('hintsOf and helpOf', () => {
	const table: readonly Binding<number>[] = [
		bound(['up', 'down', 'j', 'k'], 'move'),
		bound(['left', 'right'], 'pans'),
		bound([' '], 'toggles', { explains: 'toggles the pointed row' }),
		bound(['typed'], 'filters'),
		bound(['x'], 'stops it', { shown: 'help' }),
		bound(['enter'], 'runs', { label: '⏎' }),
		bound(['esc', 'q'], 'quits', { shown: 'never' }),
	];

	test('the hint line names each key the line shows, arrows paired and space spelled out', () => {
		expect(hintsOf(table)).toEqual([
			['↑↓ j k', 'move'],
			['←→', 'pans'],
			['space', 'toggles'],
			['type', 'filters'],
			['⏎', 'runs'],
		]);
	});

	test('the ? list names every key but the hidden, each as it explains itself', () => {
		expect(helpOf(table)).toEqual([
			['↑↓ j k', 'move'],
			['←→', 'pans'],
			['space', 'toggles the pointed row'],
			['type', 'filters'],
			['x', 'stops it'],
			['⏎', 'runs'],
		]);
	});
});

describe('hintsWithin', () => {
	const OPENING = 1;
	const QUERYING = 2;
	const ACTING = 3;
	const MOVING = 4;
	const table: readonly Binding<number>[] = [
		bound(['enter'], 'opens the task', { rank: OPENING }),
		bound(['s'], "opens the spec's screen", { rank: ACTING }),
		bound(['/'], 'filters', { rank: QUERYING }),
		bound(['?'], 'lists the keys', { keep: true }),
		bound(['q', 'esc'], 'back to the menu', {
			keep: true,
			label: 'q',
		}),
		bound(['up', 'down', 'j', 'k'], 'move', { rank: MOVING }),
		bound(['i'], 'integrate', { shown: 'help' }),
		bound(['o'], "opens the task's page", { rank: ACTING }),
		bound(['x'], 'runs the task', { rank: ACTING }),
	];

	const keysAt = (columns: number) =>
		hintsWithin(table, columns).map(([key]) => key);

	test('keeps the kept keys and then the rest by rank as the width allows, in the order of the table, ending … when cut', () => {
		expect([36, 40, 60, 80, 140].map(keysAt)).toEqual([
			['?', 'q'],
			['?', 'q'],
			['?', 'q', '…'],
			['enter', '/', '?', 'q', '…'],
			['enter', 's', '/', '?', 'q', 'o', '…'],
		]);
		expect(hintWidth([['?', 'lists the keys'], back('the menu')])).toBe(
			37,
		);
	});

	test('answers the whole line where it fits', () => {
		expect(keysAt(200)).toEqual([
			'enter',
			's',
			'/',
			'?',
			'q',
			'↑↓ j k',
			'o',
			'x',
		]);
	});
});

describe('hintsFitting', () => {
	const line: readonly [Hint, Hint, Hint, Hint, Hint] = [
		['a', 'one'],
		['b', 'two'],
		['enter', 'runs'],
		['c', 'three'],
		back('the menu'),
	];
	const [a, b, , c] = line;

	const keysAt = (columns: number) =>
		hintsFitting(line, [a, b, c], hint => hint, columns).map(
			([key]) => key,
		);

	test('keeps the hints the optional ones lack, then adds those in their order as the width allows, ending … when cut', () => {
		expect([30, 40, 50, 60].map(keysAt)).toEqual([
			['enter', 'q'],
			['enter', 'q', '…'],
			['a', 'enter', 'q', '…'],
			['a', 'b', 'enter', 'c', 'q'],
		]);
	});
});

describe('listsKeys', () => {
	test('binds ? to toggle the list, kept on a narrow line, and leaves the state', () => {
		const toggle = mock(() => undefined);
		const help: Help = {
			open: false,
			isOpen: () => false,
			toggle,
			answer: () => false,
		};
		const row = listsKeys<number>(help);
		expect(hintsOf([row])).toEqual([['?', 'lists the keys']]);
		expect(row.keep).toBe(true);
		expect(dispatchKeys(() => [row], 7, [text('?')]).state).toBe(7);
		expect(toggle).toHaveBeenCalledTimes(1);
	});
});
