import { string } from '@optique/core/valueparser';

import { operandGroup, recording } from '../../../kit.ts';
import type { KitContext } from '../../../kit.ts';

export const task = operandGroup({
	name: 'task',
	description: "Move a spec's tasks.",
	operand: {
		metavar: 'TASK',
		value: string({ metavar: 'TASK' }),
		description: 'The task, by its id.',
	},
	over: (ctx, task): KitContext => ({ ...ctx, task }),
	commands: [
		{
			name: 'claim',
			description: 'Claim a task.',
			load: recording('spec task claim', () =>
				import('./claim.ts').then(module => module.claim),
			),
		},
		{
			name: 'log',
			description: "Write to a task's log.",
			load: recording('spec task log', () =>
				import('./log.ts').then(module => module.log),
			),
		},
	],
});
