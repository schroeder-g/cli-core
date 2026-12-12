import { group } from '../../kit.ts';
import { apply } from './apply.ts';
import { promote } from './promote.ts';

export const deploy = group({
	name: 'deploy',
	description: 'Ship a release.',
	footer: ['Each deploy is logged.', 'Run one at a time.'],
	aliases: ['ship'],
	commands: [apply, promote],
});
