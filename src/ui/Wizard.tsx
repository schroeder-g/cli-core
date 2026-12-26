import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

import type { WizardState, WizardStep } from './hooks/useWizard.ts';

/** What one step draws, a component of its own so its hooks are its. */
function Step<A>({
	step,
	state,
}: {
	readonly step: WizardStep<A>;
	readonly state: WizardState<A>;
}): ReactNode {
	return step.render(state.answers, state.part);
}

/**
 * A wizard's step: its title and its number of the total on one line,
 * the title cut at the edge and the number kept, over what the step
 * draws, mounted anew for each step.
 */
export function Wizard<A>({
	steps,
	state,
}: {
	readonly steps: readonly WizardStep<A>[];
	readonly state: WizardState<A>;
}): ReactNode {
	const index = steps.findIndex(step => step.id === state.at);
	const step = steps[index];
	if (step === undefined) return null;
	return (
		<Box flexDirection='column'>
			<Box>
				<Text
					bold
					wrap='truncate-end'
				>
					{step.title}
				</Text>
				<Box flexShrink={0}>
					<Text
						dimColor
						wrap='truncate-end'
					>{` (${index + 1} of ${steps.length})`}</Text>
				</Box>
			</Box>
			<Step
				key={step.id}
				step={step}
				state={state}
			/>
		</Box>
	);
}
