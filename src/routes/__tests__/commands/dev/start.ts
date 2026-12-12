import { object } from '@optique/core/constructs';
import { flag } from '@optique/core/primitives';

import { leaf, saying } from '../../kit.ts';

export const start = leaf({
	name: 'start',
	description: 'Start the stack.',
	args: object({ fresh: flag('--fresh') }),
	plan: ({ fresh }) => saying(fresh ? 'start fresh' : 'start'),
});
