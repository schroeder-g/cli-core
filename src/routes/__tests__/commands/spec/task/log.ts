import { leaf, saying } from '../../../kit.ts';

export const log = leaf({
	name: 'log',
	description: "Write to a task's log.",
	plan: () => saying('log'),
});
