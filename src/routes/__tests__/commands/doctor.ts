import { leaf, saying } from '../kit.ts';

export const doctor = leaf({
	name: 'doctor',
	description: 'Check the machine.',
	plan: () => saying('doctor'),
});
