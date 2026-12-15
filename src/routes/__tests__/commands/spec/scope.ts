import { choice } from '@optique/core/valueparser';

import type { OperandScope } from '../../../../core/command.ts';
import type { KitContext } from '../../kit.ts';

export const SPEC_SCOPE = {
	operand: {
		metavar: 'SPEC',
		value: choice(['alpha', 'beta'], { metavar: 'SPEC' }),
		description: 'The spec, by its name.',
	},
	over: (ctx, spec) => ({ ...ctx, spec }),
} satisfies OperandScope<KitContext, string>;
