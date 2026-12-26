import type { ReactNode } from 'react';

import { keysOver } from '../keys.ts';
import type { Binding, KeyTable } from '../keys.ts';
import { useKeyed } from './useKeyed.ts';

/** A step's id: the key its answer is kept under. */
type StepId<A> = keyof A & string;

/** The answers given so far, each under its step's id. */
type Answered<A> = Readonly<Partial<A>>;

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
	readonly id: K;
	/** What the wizard's first line names the step. */
	readonly title: string;
	/** The state the step starts in each time the wizard comes to it. */
	readonly open: (given: WizardGiven<A, K>) => P;
	/**
	 * The step's keys over its own state. `next(value)` answers the step
	 * from a binding's `act`: the wizard moves on whatever that `act`
	 * then answers.
	 */
	readonly keys: (
		given: WizardGiven<A, K> & {
			readonly next: (value: A[K]) => void;
		},
	) => KeyTable<P>;
	readonly render: (
		given: WizardGiven<A, K> & { readonly part: P },
	) => ReactNode;
}

/** A step as a wizard holds it, made by `wizardStep`. */
export interface WizardStep<A> {
	readonly id: StepId<A>;
	readonly title: string;
	readonly open: (answers: Answered<A>) => unknown;
	/** `next` takes the answers with this step's put in. */
	readonly keys: (
		answers: Answered<A>,
		next: (answers: Answered<A>) => void,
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
	/** Every step's answer by id, once the last step has answered. */
	readonly onDone: (answers: A) => void;
	/** Escape on the first step. */
	readonly onCancel: () => void;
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
	): WizardStep<A> => {
		const given = (answers: Answered<A>): WizardGiven<A, K> => ({
			answers,
			answer: answers[spec.id],
		});

		return {
			id: spec.id,
			title: spec.title,
			open: answers => spec.open(given(answers)),
			keys: (answers, next) =>
				keysOver(
					spec.keys({
						...given(answers),
						next: value => next({ ...answers, [spec.id]: value }),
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

const complete = <A>(
	steps: readonly WizardStep<A>[],
	answers: Answered<A>,
): answers is A => steps.every(step => step.id in answers);

/**
 * The wizard once the step at `index` has answered: on the next step,
 * or over, `onDone` called, where it was the last. A step left without
 * an answer, as a list that grew leaves one, is gone to first.
 */
function answered<A>(
	steps: readonly WizardStep<A>[],
	index: number,
	answers: Answered<A>,
	onDone: (answers: A) => void,
): WizardState<A> {
	const following = steps[index + 1];
	if (following !== undefined) return entered(following, answers);
	if (!complete(steps, answers))
		return entered(
			steps.find(step => !(step.id in answers)),
			answers,
		);
	onDone(answers);
	return { at: steps[index]?.id, answers, part: undefined, over: true };
}

/**
 * A wizard's keys: its step's own first, then Escape, which goes back a
 * step, opening it with the answer it gave, and cancels on the first.
 * A step's `next` moves the wizard on, and the keys after it in a burst
 * reach the next step, whatever the step's binding answers; the last
 * step's calls `onDone`, once. Its Escape row is named only where the
 * step lists no Escape of its own. A wizard that is over lists no key.
 */
export const wizardKeys =
	<A>(
		steps: readonly WizardStep<A>[],
		{ onDone, onCancel }: WizardKeys<A>,
	): KeyTable<WizardState<A>> =>
	state => {
		const index = steps.findIndex(step => step.id === state.at);
		const step = steps[index];
		if (state.over || step === undefined) return [];

		const taken: Answered<A>[] = [];
		const own = keysOver(
			step.keys(state.answers, answers => taken.push(answers)),
			(now: WizardState<A>) => now.part,
			(now, part) => ({ ...now, part }),
		)(state).map((binding): Binding<WizardState<A>> => ({
			...binding,
			act: (now, press) => {
				taken.length = 0;
				const next = binding.act(now, press);
				const answers = taken.at(-1);
				return answers === undefined
					? next
					: answered(steps, index, answers, onDone);
			},
		}));

		const shown = own.some(binding => binding.keys.includes('esc'))
			? 'never'
			: 'line';
		const previous = steps[index - 1];
		return [
			...own,
			previous === undefined
				? {
						keys: ['esc'],
						does: 'cancels',
						shown,
						act: now => {
							onCancel();
							return { ...now, over: true };
						},
					}
				: {
						keys: ['esc'],
						does: 'back',
						explains: 'goes back a step, keeping every answer',
						shown,
						act: now => entered(previous, now.answers),
					},
		];
	};

/**
 * A wizard alone on a screen: its state, from its first step, driven by
 * `wizardKeys`.
 */
export function useWizard<A>(
	steps: readonly WizardStep<A>[],
	keys: WizardKeys<A>,
): WizardState<A> {
	const [state] = useKeyed(wizardOf(steps), wizardKeys(steps, keys));
	return state;
}
