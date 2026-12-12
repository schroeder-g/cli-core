import { leaf, saying } from '../../kit.ts';

export const status = leaf({
	name: 'status',
	description: "Show a spec's state.",
	plan: () => saying('status'),
});
