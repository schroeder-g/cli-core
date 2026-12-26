import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

import type { WizardState, WizardStep } from './hooks/useWizard.ts';

/**
 * A wizard's step: its title and its number of the total on one line,
 * cut at the edge, over what the step draws.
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
			<Text wrap='truncate-end'>
				<Text bold>{step.title}</Text>
				<Text dimColor>{` (${index + 1} of ${steps.length})`}</Text>
			</Text>
			{step.render(state.answers, state.part)}
		</Box>
	);
}
