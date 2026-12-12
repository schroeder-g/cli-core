import { leaf, saying } from '../../kit.ts';

export const show = leaf({
	name: 'show',
	description: 'Show a spec.',
	plan: () => saying('show'),
});
