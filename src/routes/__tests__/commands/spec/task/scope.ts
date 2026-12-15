import { string } from '@optique/core/valueparser';

import type { OperandScope } from '../../../../../core/command.ts';
import type { KitContext } from '../../../kit.ts';

export const TASK_SCOPE = {
	operand: {
		metavar: 'TASK',
		value: string({ metavar: 'TASK' }),
		description: 'The task, by its id.',
	},
	over: (ctx, task) => ({ ...ctx, task }),
} satisfies OperandScope<KitContext, string>;
