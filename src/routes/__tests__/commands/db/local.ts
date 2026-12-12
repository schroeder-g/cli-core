import { leaf, saying } from '../../kit.ts';

export const list = leaf({
	name: 'list',
	description: 'List the local databases.',
	plan: () => saying('list'),
});

export const reset = leaf({
	name: 'reset',
	description: 'Reset a local database.',
	plan: () => saying('reset'),
});
