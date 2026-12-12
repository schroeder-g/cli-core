import { object } from '@optique/core/constructs';
import { option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import { leaf, saying } from '../../kit.ts';

export const apply = leaf({
	name: 'apply',
	description: 'Apply a release to an environment.',
	footer: 'Apply never promotes.',
	args: object({
		env: option('-e', '--env', string({ metavar: 'ENV' })),
	}),
	plan: ({ env }) => saying(`apply ${env}`),
});
