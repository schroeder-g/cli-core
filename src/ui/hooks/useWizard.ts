import { useState } from 'react';
import type { ReactNode } from 'react';

import { keysOver, listsKeys } from '../keys.ts';
import type { Binding, KeyTable } from '../keys.ts';
import type { Help } from './useHelp.ts';
import { useKeyed } from './useKeyed.ts';

/** A step's id: the key its answer is kept under. */
type StepId<A> = keyof A & string;

/** The answers given so far, each under its step's id. */
type Answered<A> = Readonly<Partial<A>>;

/** What a step asked of the wizard in one `act`. */
type Move<A> = { readonly answers: Answered<A> } | 'back';

/** What a step is handed whenever it is opened, keyed or drawn. */
export interface WizardGiven<A, K extends StepId<A>> {
	/** Every answer given so far, by step id, later steps' included. */
	readonly answers: Answered<A>;
	/** The answer this step gave before, where the user came back to it. */
	readonly answer: A[K] | undefined;
}

/**
 * One step as a program writes it: the answer it gives is `A[K]`, and
 * `P` is the state it works in until it answers, a text being typed or
 * a pointed option.
 */
export interface WizardStepSpec<A, K extends StepId<A>, P> {
	/** The member of `A` it answers; no other step of the list has it. */
	readonly id: K;
	/** What the wizard's first line names the step. */
	readonly title: string;
	/** The state the step starts in each time the wizard comes to it. */
	readonly open: (given: WizardGiven<A, K>) => P;
	/**
	 * The step's keys over its own state. A binding's `act` calls
	 * `next(value)` to answer the step, or `back()` to do what the
	 * wizard's Escape does, and the wizard moves whatever that `act`
	 * then answers. A component that lists Escape itself, as a select
	 * does, is given `back` as its cancel. Either is read as `act`
	 * returns: one called later, as from a promise, is lost.
	 */
	readonly keys: (
		given: WizardGiven<A, K> & {
			readonly next: (value: A[K]) => void;
			readonly back: () => void;
		},
	) => KeyTable<P>;
	/**
	 * What the step draws, as a component of its own, mounted anew each
	 * time the wizard comes to the step: it may call hooks.
	 */
	readonly render: (
		given: WizardGiven<A, K> & { readonly part: P },
	) => ReactNode;
}

/** A step as a wizard holds it, made by `wizardStep`; `K` is its id. */
export interface WizardStep<A, K extends StepId<A> = StepId<A>> {
	readonly id: K;
	readonly title: string;
	readonly open: (answers: Answered<A>) => unknown;
	/** `answered` takes the answers with this step's put in. */
	readonly keys: (
		answers: Answered<A>,
		answered: (answers: Answered<A>) => void,
		back: () => void,
	) => KeyTable<unknown>;
	readonly render: (answers: Answered<A>, part: unknown) => ReactNode;
}

/** Where a wizard is: the step it is on and every answer given. */
export interface WizardState<A> {
	/** The id of the step it is on; none where it has no step. */
	readonly at: StepId<A> | undefined;
	/** The answers by step id, kept when the user goes back. */
	readonly answers: Answered<A>;
	/** The state the step it is on works in, as that step opened it. */
	readonly part: unknown;
	/** Whether it has answered or been cancelled, and takes no key. */
	readonly over: boolean;
}

export interface WizardKeys<A> {
	/**
	 * The answer of every step listed, by id, once the last step has
	 * answered. `wizardKeys` types it over the ids of the steps it is
	 * given, so a member of the answers no listed step has is not in it.
	 */
	readonly onDone: (answers: A) => void;
	/** Escape on the first step. */
	readonly onCancel: () => void;
}

export interface WizardOptions<A> {
	/** The answers the wizard starts from. */
	readonly answers?: Answered<A>;
	/** The screen's ? list: `?` then opens it, on every step. */
	readonly help?: Help;
}

/** A wizard alone on a screen, as `useWizard` answers it. */
export interface Wizarding<A> {
	readonly state: WizardState<A>;
	/** The keys of the state it is in, for its hint line and ? list. */
	readonly bindings: readonly Binding<WizardState<A>>[];
	/** Puts the wizard in a state, as `wizardOf` makes one to start over. */
	readonly set: (next: WizardState<A>) => void;
}

/** One answer a step may leave while a binding acts, read once. */
function slot<T>(): {
	put: (value: T) => void;
	take: () => T | undefined;
} {
	let held: T | undefined;
	return {
		put: value => {
			held = value;
		},
		take: () => {
			const was = held;
			held = undefined;
			return was;
		},
	};
}

const entered = <A>(
	step: WizardStep<A> | undefined,
	answers: Answered<A>,
): WizardState<A> => ({
	at: step?.id,
	answers,
	part: step?.open(answers),
	over: false,
});

/**
 * Makes the steps of a wizard answering `A`, one member of `A` a step:
 * `wizardStep<Answers>()({ id, title, open, keys, render })`.
 */
export const wizardStep =
	<A>() =>
	<K extends StepId<A>, P>(
		spec: WizardStepSpec<A, K, P>,
	): WizardStep<A, K> => {
		const given = (answers: Answered<A>): WizardGiven<A, K> => ({
			answers,
			answer: Object.hasOwn(answers, spec.id)
				? answers[spec.id]
				: undefined,
		});

		return {
			id: spec.id,
			title: spec.title,
			open: answers => spec.open(given(answers)),
			keys: (answers, answered, back) =>
				keysOver(
					spec.keys({
						...given(answers),
						next: value => answered({ ...answers, [spec.id]: value }),
						back,
					}),
					// The wizard hands a step only the part that step opened.
					(part: unknown) => part as P,
					(_, part) => part,
				),
			render: (answers, part) =>
				spec.render({ ...given(answers), part: part as P }),
		};
	};

/** A wizard on its first step, holding the answers it starts from. */
export const wizardOf = <A>(
	steps: readonly WizardStep<A>[],
	// No answer is every answer left out, whatever `A` holds.
	answers: Answered<A> = {} as Answered<A>,
): WizardState<A> => entered(steps[0], answers);

const complete = <A, K extends StepId<A>>(
	steps: readonly WizardStep<A, K>[],
	answers: Answered<A>,
): answers is Answered<A> & Pick<A, K> =>
	steps.every(step => Object.hasOwn(answers, step.id));

/**
 * The wizard once the step at `index` has answered: on the next step,
 * or over, `onDone` called, where it was the last, the step's state
 * kept for a screen that still draws it. Where the list changed under
 * the wizard and a step of it holds no answer, that step is gone to
 * first.
 */
function answered<A, K extends StepId<A>>(
	steps: readonly WizardStep<A, K>[],
	index: number,
	now: WizardState<A>,
	answers: Answered<A>,
	onDone: (answers: Pick<A, K>) => void,
): WizardState<A> {
	const following = steps[index + 1];
	if (following !== undefined) return entered(following, answers);
	if (!complete(steps, answers))
		return entered(
			steps.find(step => !Object.hasOwn(answers, step.id)),
			answers,
		);
	onDone(answers);
	return { ...now, answers, over: true };
}

/**
 * A wizard's keys: its step's own first, then Escape, which goes back a
 * step, opening it with the answer it gave, and cancels on the first.
 * A step's `next` moves the wizard on, and the keys after it in a burst
 * reach the next step, whatever the step's binding answers; the last
 * step's calls `onDone`, once, and the keys after it reach whatever the
 * screen lists after these. A step's `back` does what Escape does. The
 * Escape row is named only where the step lists no Escape of its own.
 * A wizard that is over lists no key.
 *
 * `onDone` is handed the answers of the steps listed: a list that
 * leaves a member of `A` out, or two steps with one id, is the
 * caller's to avoid.
 */
export const wizardKeys =
	<A, K extends StepId<A> = StepId<A>>(
		steps: readonly WizardStep<A, K>[],
		{ onDone, onCancel }: WizardKeys<Pick<A, K>>,
	): KeyTable<WizardState<A>> =>
	state => {
		const index = steps.findIndex(step => step.id === state.at);
		const step = steps[index];
		if (state.over || step === undefined) return [];

		const previous = steps[index - 1];

		const left = (now: WizardState<A>): WizardState<A> => {
			if (previous !== undefined) return entered(previous, now.answers);
			onCancel();
			return { ...now, over: true };
		};

		const asked = slot<Move<A>>();
		const own = keysOver(
			step.keys(
				state.answers,
				answers => asked.put({ answers }),
				() => asked.put('back'),
			),
			(now: WizardState<A>) => now.part,
			(now, part) => ({ ...now, part }),
		)(state).map((binding): Binding<WizardState<A>> => ({
			...binding,
			act: (now, press) => {
				asked.take();
				const next = binding.act(now, press);
				const move = asked.take();
				if (move === undefined) return next;
				return move === 'back'
					? left(now)
					: answered(steps, index, now, move.answers, onDone);
			},
		}));

		return [
			...own,
			{
				keys: ['esc'],
				does: previous === undefined ? 'cancels' : 'back',
				explains:
					previous === undefined
						? 'cancels'
						: 'goes back a step, keeping every answer but not what this step holds unanswered',
				shown: own.some(binding => binding.keys.includes('esc'))
					? 'never'
					: 'line',
				keep: true,
				act: left,
			},
		];
	};

/**
 * A wizard alone on a screen: its state, opened once on its first step,
 * driven by `wizardKeys`, with the bindings of the state it is in.
 */
export function useWizard<A, K extends StepId<A> = StepId<A>>(
	steps: readonly WizardStep<A, K>[],
	keys: WizardKeys<Pick<A, K>>,
	{ answers, help }: WizardOptions<A> = {},
): Wizarding<A> {
	const [initial] = useState(() => wizardOf(steps, answers));
	const wizard = wizardKeys(steps, keys);

	const table: KeyTable<WizardState<A>> = now => [
		...(help === undefined ? [] : [listsKeys<WizardState<A>>(help)]),
		...wizard(now),
	];

	const [state, set] = useKeyed(initial, table, { help });
	return { state, bindings: table(state), set };
}
