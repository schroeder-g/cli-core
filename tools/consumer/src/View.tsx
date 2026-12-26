import {
	Dialog,
	dialogKeys,
	Hints,
	hintsOf,
	pointedOf,
	Select,
	selecting,
	selectKeys,
	STOP,
	Title,
	useKeyed,
} from '@four7/cli-core/ui';
import type {
	KeyTable,
	Selecting,
	SelectOption,
} from '@four7/cli-core/ui';
import { Text } from 'ink';

const KINDS: readonly SelectOption[] = [
	{ value: 'todo', label: 'To do', description: 'still open' },
	{ value: 'done', label: 'Done', disabled: true },
	{ value: 'idea', label: 'Ideas' },
];

/**
 * The view's keys: the select's until it answers, then the dialog's
 * over what it picked, which esc takes back to the select.
 */
const keysOf =
	(onDone: () => void): KeyTable<Selecting> =>
	state =>
		state.answered
			? dialogKeys<Selecting>({
					onConfirm: () => {
						onDone();
						return STOP;
					},
					onCancel: now => ({ ...now, answered: false }),
					confirms: 'clears them',
					cancels: 'goes back',
				})(state)
			: [
					...selectKeys(KINDS, { onPick: () => {} })(state),
					{
						keys: ['q'],
						does: 'quits',
						act: () => {
							onDone();
							return STOP;
						},
					},
				];

export function View({ onDone }: { readonly onDone: () => void }) {
	const table = keysOf(onDone);
	const [state] = useKeyed(selecting(KINDS), table);
	const hints = hintsOf(table(state));
	const picked = KINDS[pointedOf(KINDS, state) ?? 0]?.label ?? '';
	return state.answered ? (
		<Dialog
			title={`Clear ${picked}?`}
			hints={hints}
		>
			<Text>Every note of that kind goes.</Text>
		</Dialog>
	) : (
		<>
			<Title
				name='nt'
				sub='notes'
			/>
			<Select
				options={KINDS}
				state={state}
			/>
			<Hints hints={hints} />
		</>
	);
}
