import { object } from '@optique/core/constructs';
import { optional } from '@optique/core/modifiers';
import { option } from '@optique/core/primitives';
import { choice } from '@optique/core/valueparser';

import { leaf, saying } from '../../../kit.ts';

export const claim = leaf({
	name: 'claim',
	description: 'Claim a task.',
	args: object({
		owner: optional(
			option('--owner', choice(['al', 'bo'], { metavar: 'OWNER' })),
		),
	}),
	plan: ({ owner }) => saying(`claim ${owner ?? 'nobody'}`),
});
