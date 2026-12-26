import type { Binding, KeyPress, KeyTable } from '../keys.ts';
import { windowOf } from './useScroll.ts';
import type { Scroll } from './useScroll.ts';

/** One option of a select: what picking it answers and how it reads. */
export interface SelectOption<V = string> {
	/**
	 * What it answers. The options of one select hold different values,
	 * and a multi-select finds a chosen value's option as a `Set` does:
	 * an object by identity, so its options are kept between renders.
	 */
	readonly value: V;
	readonly label: string;
	readonly description?: string;
	/** Drawn dim; the pointer skips it and no key picks or toggles it. */
	readonly disabled?: boolean;
}

/**
 * Where a select is: its window, the option the pointer was last put
 * on as `at`, and whether it has answered, after which it takes no key.
 * Options come, go and turn disabled under it, so read the pointed
 * option from `pointedOf`.
 */
export interface Selecting extends Scroll {
	readonly answered: boolean;
}

/** Where a multi-select is, and what it holds. */
export interface MultiSelecting<V = string> extends Selecting {
	/** The values chosen, in the order they were toggled on. */
	readonly chosen: ReadonlySet<V>;
	/**
	 * Why the last toggle or enter was refused, for the screen's notice;
	 * `undefined` once the select takes another key.
	 */
	readonly refused: string | undefined;
}

export interface SelectKeys<V = string> {
	/**
	 * Told the pointed option's value, once. The state turns `answered`
	 * when the handler returns, over anything the handler set, so a
	 * screen that asks again sets a new `selecting(options)` after the
	 * key, not inside the handler.
	 */
	readonly onPick: (value: V) => void;
	/** Told of esc, once. Left out, esc is not listed and is the screen's. */
	readonly onCancel?: () => void;
	/**
	 * The rows the select is drawn in, the `height` its component is
	 * given; every option by default. A page is that many rows, so a
	 * select drawn shorter than its keys were told pages too far.
	 */
	readonly height?: number;
}

export interface MultiSelectKeys<V = string> {
	/** The fewest values enter submits; none by default. */
	readonly least?: number;
	/** The most values enter submits; every one by default. */
	readonly most?: number;
	/**
	 * Told the chosen options' values in the options' order, once. The
	 * state turns `answered` when the handler returns, as `onPick` has
	 * it.
	 */
	readonly onSubmit: (values: readonly V[]) => void;
	/** Told of esc, once. Left out, esc is not listed and is the screen's. */
	readonly onCancel?: () => void;
	/**
	 * Told why a toggle or an enter was refused, as it is refused. The
	 * state holds the same words as `refused` until the next key.
	 */
	readonly onRefused?: (words: string) => void;
	/** The rows the select is drawn in, as `SelectKeys` has it. */
	readonly height?: number;
}

type Options = readonly SelectOption<unknown>[];

/** Whether a press goes towards the first option. */
const back = (press: KeyPress): boolean =>
	'key' in press
		? press.key === 'up' || press.key === 'pageup'
		: press.text === 'g';

/**
 * The first option that is not disabled at `from` or after it, a `step`
 * at a time.
 */
function enabledFrom(
	options: Options,
	from: number,
	step: number,
): number | undefined {
	for (let at = from; at >= 0 && at < options.length; at += step)
		if (options[at]?.disabled !== true) return at;
	return undefined;
}

/**
 * The option a select points at over `options` as they now are: the one
 * its pointer was put on, held within them, or the nearest that is not
 * disabled, after it first; none where all are disabled or there are
 * none.
 */
export function pointedOf(
	options: Options,
	{ at = 0 }: Scroll,
): number | undefined {
	const held = Math.max(0, Math.min(at, options.length - 1));
	return (
		enabledFrom(options, held, 1) ?? enabledFrom(options, held, -1)
	);
}

/**
 * The keys that move the pointer from `at` over the options that can be
 * pointed, the window following; none where no other option can be.
 */
function moveKeys<S extends Selecting>(
	options: Options,
	height: number,
	at: number | undefined,
): Binding<S>[] {
	const count = options.length;
	const first = enabledFrom(options, 0, 1);
	const last = enabledFrom(options, count - 1, -1);
	if (at === undefined || (first === at && last === at)) return [];

	// The window moves from where it is drawn, which is not `state.top`
	// once the height or the options changed under it.
	const to = (state: S, row: number | undefined): S => {
		if (row === undefined) return state;
		const drawn = windowOf({ top: state.top, at }, count, height);
		const { top } = windowOf(
			{ top: drawn.top, at: row },
			count,
			height,
		);
		return top === state.top && row === state.at
			? state
			: { ...state, top, at: row };
	};

	return [
		{
			keys: ['up', 'down'],
			does: 'moves',
			explains: 'moves to the option above or below',
			act: (state, press) => {
				const step = back(press) ? -1 : 1;
				return to(state, enabledFrom(options, at + step, step) ?? at);
			},
		},
		{
			keys: ['pageup', 'pagedown'],
			label: 'PgUp PgDn',
			does: 'pages',
			explains: 'moves a page',
			shown: 'help',
			act: (state, press) => {
				const step = back(press) ? -1 : 1;
				const { size } = windowOf(state, count, height);
				const from = Math.max(0, Math.min(at + step * size, count - 1));
				return to(
					state,
					enabledFrom(options, from, step)
						?? enabledFrom(options, from, -step),
				);
			},
		},
		{
			keys: ['g', 'G'],
			does: 'jumps',
			explains:
				'jumps to the first or the last option that can be picked',
			shown: 'help',
			act: (state, press) => to(state, back(press) ? first : last),
		},
	];
}

const cancels = <S extends Selecting>(
	onCancel: (() => void) | undefined,
): Binding<S>[] =>
	onCancel === undefined
		? []
		: [
				{
					keys: ['esc'],
					does: 'cancels',
					keep: true,
					act: state => {
						onCancel();
						return { ...state, answered: true };
					},
				},
			];

/** `binding`, its key ending the refusal a multi-select holds. */
const settling = <V>(
	binding: Binding<MultiSelecting<V>>,
): Binding<MultiSelecting<V>> => ({
	...binding,
	act: (state, press) => {
		const next = binding.act(state, press);
		return typeof next === 'symbol' || next.refused === undefined
			? next
			: { ...next, refused: undefined };
	},
});

/**
 * Why no more can be chosen over `held`, the options chosen: with what
 * to do about it where a key can.
 */
const atMost = (most: number, held: Options): string =>
	held.some(option => option.disabled !== true)
		? `pick at most ${most}: unpick one first`
		: `pick at most ${most}`;

/**
 * Why `held` is too few, and how many can be reached where `least`
 * cannot.
 */
function atLeast<V>(
	least: number,
	most: number,
	options: readonly SelectOption<V>[],
	chosen: ReadonlySet<V>,
	held: Options,
): string {
	const open = options.filter(
		option => option.disabled !== true && !chosen.has(option.value),
	);
	const reach = Math.min(most, held.length + open.length);
	return reach >= least
		? `pick at least ${least}`
		: `at least ${least} are needed, and only ${reach} can be picked`;
}

/**
 * A select as it opens over `options`: on the first option that is not
 * disabled, and on none where all are.
 */
export function selecting(options: Options): Selecting {
	const at = enabledFrom(options, 0, 1);
	return at === undefined
		? { top: 0, answered: false }
		: { top: 0, at, answered: false };
}

/**
 * A multi-select as it opens, the values of `chosen` that an option
 * holds chosen at first.
 */
export function multiSelecting<V = string>(
	options: readonly SelectOption<V>[],
	chosen: Iterable<V> = [],
): MultiSelecting<V> {
	const values = new Set(options.map(option => option.value));
	return {
		...selecting(options),
		chosen: new Set([...chosen].filter(value => values.has(value))),
		refused: undefined,
	};
}

/**
 * A select's keys: ↑↓, PgUp and PgDn, g and G move the pointer, never
 * onto a disabled option nor past either end; enter answers the pointed
 * option's value through `onPick` and esc cancels, either one once,
 * after which no key is listed. Enter is listed only over a pointed
 * option, and esc only with an `onCancel`.
 */
export const selectKeys =
	<V = string>(
		options: readonly SelectOption<V>[],
		{ onPick, onCancel, height = options.length }: SelectKeys<V>,
	): KeyTable<Selecting> =>
	state => {
		if (state.answered) return [];
		const at = pointedOf(options, state);
		const pointed = at === undefined ? undefined : options[at];
		return [
			...moveKeys<Selecting>(options, height, at),
			...(pointed === undefined
				? []
				: [
						{
							keys: ['enter'],
							does: 'picks',
							keep: true,
							act: (now: Selecting): Selecting => {
								onPick(pointed.value);
								return { ...now, answered: true };
							},
						},
					]),
			...cancels<Selecting>(onCancel),
		];
	};

/**
 * A multi-select's keys: a select's moves, space toggling the pointed
 * option, enter answering the chosen options' values in the options'
 * order through `onSubmit`, and esc cancelling. A toggle that would
 * choose more than `most`, and an enter over fewer than `least` or
 * more than `most`, change what is chosen in nothing: the state holds
 * why as `refused` until the next key, and `onRefused` is told. Both
 * counts are of the options chosen, so a chosen value no option holds
 * counts for nothing.
 */
export const multiSelectKeys =
	<V = string>(
		options: readonly SelectOption<V>[],
		{
			least = 0,
			most = options.length,
			onSubmit,
			onCancel,
			onRefused,
			height = options.length,
		}: MultiSelectKeys<V>,
	): KeyTable<MultiSelecting<V>> =>
	state => {
		if (state.answered) return [];
		const { chosen } = state;
		const at = pointedOf(options, state);
		const pointed = at === undefined ? undefined : options[at];
		const held = options.filter(option => chosen.has(option.value));

		const refuse = (
			now: MultiSelecting<V>,
			words: string,
		): MultiSelecting<V> => {
			onRefused?.(words);
			return now.refused === words ? now : { ...now, refused: words };
		};

		return [
			...moveKeys<MultiSelecting<V>>(options, height, at).map(settling),
			...(pointed === undefined
				? []
				: [
						{
							keys: [' '],
							does: 'toggles',
							act: (now: MultiSelecting<V>): MultiSelecting<V> => {
								const { value } = pointed;
								if (chosen.has(value))
									return {
										...now,
										chosen: new Set(
											[...chosen].filter(other => other !== value),
										),
										refused: undefined,
									};
								if (held.length >= most)
									return refuse(now, atMost(most, held));
								return {
									...now,
									chosen: new Set([...chosen, value]),
									refused: undefined,
								};
							},
						},
					]),
			{
				keys: ['enter'],
				does: 'submits',
				keep: true,
				act: now => {
					if (held.length > most)
						return refuse(now, atMost(most, held));
					if (held.length < least)
						return refuse(
							now,
							atLeast(least, most, options, chosen, held),
						);
					onSubmit(held.map(option => option.value));
					return { ...now, answered: true, refused: undefined };
				},
			},
			...cancels<MultiSelecting<V>>(onCancel),
		];
	};
