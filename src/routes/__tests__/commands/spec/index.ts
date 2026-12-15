import { operandGroup, recording } from '../../kit.ts';
import { SPEC_SCOPE } from './scope.ts';

export const spec = operandGroup({
	name: 'spec',
	description: 'Read and write one spec.',
	...SPEC_SCOPE,
	commands: [
		{
			name: 'show',
			description: 'Show a spec.',
			load: recording('spec show', () =>
				import('./show.ts').then(module => module.show),
			),
		},
		{
			name: 'status',
			description: "Show a spec's state.",
			load: recording('spec status', () =>
				import('./status.ts').then(module => module.status),
			),
		},
		{
			name: 'task',
			description: "Move a spec's tasks.",
			group: {
				operand: {
					metavar: 'TASK',
					description: 'The task, by its id.',
				},
				whole: recording('spec task', () =>
					import('./task/index.ts').then(module => module.task),
				),
				members: [
					{ name: 'claim', description: 'Claim a task.' },
					{ name: 'log', description: "Write to a task's log." },
				],
			},
		},
	],
});
