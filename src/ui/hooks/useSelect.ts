import type { Binding, KeyPress, KeyTable } from '../keys.ts';
import { scrolledTo, windowOf } from './useScroll.ts';
import type { Scroll } from './useScroll.ts';

/** One option of a select: what picking it answers and how it reads. */
export interface SelectOption<V = string> {
	readonly value: V;
	readonly label: string;
	readonly description?: string;
	/** Drawn dim; the pointer skips it and no key picks or toggles it. */
	readonly disabled?: boolean;
}

/**
 * Where a select is: its window, the pointed option's index as `at`,
 * left out where every option is disabled, and whether it has answered,
 * after which it takes no key.
 */
export interface Selecting extends Scroll {
	readonly answered: boolean;
}

/** Where a multi-select is, and the values chosen, in toggle order. */
export interface MultiSelecting<V = string> extends Selecting {
	readonly chosen: ReadonlySet<V>;
}

export interface SelectKeys<V> {
	/** Told the pointed option's value, once. */
	readonly onPick: (value: V) => void;
	readonly onCancel: () => void;
	/** The rows the select is drawn in; every option by default. */
	readonly height?: number;
}

export interface MultiSelectKeys<V> {
	/** The fewest values enter submits; none by default. */
	readonly least?: number;
	/** The most values that can be chosen; every one by default. */
	readonly most?: number;
	/** Told the chosen values in the options' order, once. */
	readonly onSubmit: (values: readonly V[]) => void;
	readonly onCancel: () => void;
	/** Told why a toggle or a submit was refused, for a notice. */
	readonly onRefused: (words: string) => void;
	/** The rows the select is drawn in; every option by default. */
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
 * at a time; -1 where there is none.
 */
function enabledFrom(
	options: Options,
	from: number,
	step: number,
): number {
	for (let at = from; at >= 0 && at < options.length; at += step)
		if (options[at]?.disabled !== true) return at;
	return -1;
}

/**
 * The keys that move the pointer over the options that can be pointed,
 * the window following; none where no other option can be.
 */
function moveKeys<S extends Selecting>(
	options: Options,
	height: number,
	{ at }: S,
): Binding<S>[] {
	const last = options.length - 1;
	const first = enabledFrom(options, 0, 1);
	if (at === undefined || first === enabledFrom(options, last, -1))
		return [];

	// -1 is no option to move to, and a move to the pointed option
	// answers the state it was handed.
	const to = (state: S, row: number): S => {
		if (row === -1) return state;
		const next = scrolledTo(state, row, options.length, height);
		return next === state ? state : { ...state, ...next };
	};

	return [
		{
			keys: ['up', 'down'],
			does: 'moves',
			explains: 'moves to the next option',
			act: (state, press) => {
				const step = back(press) ? -1 : 1;
				return to(state, enabledFrom(options, at + step, step));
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
				const { size } = windowOf(state, options.length, height);
				const from = Math.max(0, Math.min(at + step * size, last));
				const onwards = enabledFrom(options, from, step);
				return to(
					state,
					onwards === -1 ? enabledFrom(options, from, -step) : onwards,
				);
			},
		},
		{
			keys: ['g', 'G'],
			does: 'jumps',
			explains: 'jumps to the first or the last option',
			shown: 'help',
			act: (state, press) =>
				to(state, back(press) ? first : enabledFrom(options, last, -1)),
		},
	];
}

const cancels = <S extends Selecting>(
	onCancel: () => void,
): Binding<S> => ({
	keys: ['esc'],
	does: 'cancels',
	act: state => {
		onCancel();
		return { ...state, answered: true };
	},
});

/**
 * A select as it opens over `options` in `height` rows: on the first
 * option that is not disabled, in view, and on none where all are.
 */
export function selecting(
	options: Options,
	height: number = options.length,
): Selecting {
	const at = enabledFrom(options, 0, 1);
	return at === -1
		? { top: 0, answered: false }
		: {
				...scrolledTo({ top: 0, at }, at, options.length, height),
				answered: false,
			};
}

/** A multi-select as it opens, `chosen` its values chosen at first. */
export const multiSelecting = <V = string>(
	options: readonly SelectOption<V>[],
	height?: number,
	chosen: Iterable<V> = [],
): MultiSelecting<V> => ({
	...selecting(options, height),
	chosen: new Set(chosen),
});

/**
 * A select's keys: ↑↓, PgUp and PgDn, g and G move the pointer, never
 * onto a disabled option nor past either end; enter answers the pointed
 * option's value through `onPick` and esc cancels, either one once,
 * after which no key is listed. Enter is listed only over a pointed
 * option.
 */
export const selectKeys =
	<V>(
		options: readonly SelectOption<V>[],
		{ onPick, onCancel, height = options.length }: SelectKeys<V>,
	): KeyTable<Selecting> =>
	state => {
		if (state.answered) return [];
		const pointed =
			state.at === undefined ? undefined : options[state.at];
		return [
			...moveKeys(options, height, state),
			...(pointed === undefined || pointed.disabled === true
				? []
				: [
						{
							keys: ['enter'],
							does: 'picks',
							act: (now: Selecting): Selecting => {
								onPick(pointed.value);
								return { ...now, answered: true };
							},
						},
					]),
			cancels(onCancel),
		];
	};

/**
 * A multi-select's keys: a select's moves, space toggling the pointed
 * option, enter answering the chosen values in the options' order
 * through `onSubmit`, and esc cancelling. A toggle that would choose
 * more than `most`, and an enter over fewer than `least`, change
 * nothing and say why through `onRefused`.
 */
export const multiSelectKeys =
	<V>(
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
		const pointed =
			state.at === undefined ? undefined : options[state.at];
		return [
			...moveKeys(options, height, state),
			...(pointed === undefined || pointed.disabled === true
				? []
				: [
						{
							keys: [' '],
							does: 'toggles',
							act: (now: MultiSelecting<V>): MultiSelecting<V> => {
								const { chosen } = now;
								const { value } = pointed;
								if (chosen.has(value))
									return {
										...now,
										chosen: new Set(
											[...chosen].filter(other => other !== value),
										),
									};
								if (chosen.size >= most) {
									onRefused(`at most ${most} can be picked`);
									return now;
								}
								return { ...now, chosen: new Set([...chosen, value]) };
							},
						},
					]),
			{
				keys: ['enter'],
				does: 'submits',
				act: now => {
					if (now.chosen.size < least) {
						onRefused(`pick at least ${least}`);
						return now;
					}
					onSubmit(
						options
							.filter(option => now.chosen.has(option.value))
							.map(option => option.value),
					);
					return { ...now, answered: true };
				},
			},
			cancels(onCancel),
		];
	};
