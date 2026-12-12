import { leaf } from '../../kit.ts';

export const promote = leaf({
	name: 'promote',
	description: 'Promote staging to production.',
	plan: () => ({
		describe: () => ['promote staging'],
		run: () => 0,
	}),
});
