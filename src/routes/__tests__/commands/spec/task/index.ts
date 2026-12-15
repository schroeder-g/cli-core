import { operandGroup } from '../../../kit.ts';
import { claim } from './claim.ts';
import { log } from './log.ts';
import { TASK_SCOPE } from './scope.ts';

export const task = operandGroup({
	name: 'task',
	description: "Move a spec's tasks.",
	...TASK_SCOPE,
	commands: [claim, log],
});
