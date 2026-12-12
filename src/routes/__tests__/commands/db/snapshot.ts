import { group, leaf, saying } from '../../kit.ts';

export const snapshot = group({
	name: 'snapshot',
	description: 'Take and restore snapshots.',
	commands: [
		leaf({
			name: 'take',
			description: 'Take a snapshot.',
			plan: () => saying('take'),
		}),
		leaf({
			name: 'restore',
			description: 'Restore a snapshot.',
			plan: () => saying('restore'),
		}),
	],
});
