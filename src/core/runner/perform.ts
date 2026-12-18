import { runPlan } from '../../process/run.ts';
import type { Asked } from './contexts.ts';
import { isAction } from '../command.ts';
import type { Command, Context, Invocation } from '../command.ts';
import { Exit } from '../exit.ts';

/**
 * Plans over `ctx`, then runs the plan or the action, or describes the
 * action under a dry run it does not answer itself. `invocation`'s
 * completed line is written before a plan's first step, as an action
 * ends, and before any throw but an `Exit` is rethrown.
 */
export async function performed<C extends Context>(
	{ plan, dryRun }: Command<C> & Pick<Asked, 'dryRun'>,
	ctx: C,
	{
		write,
		invocation,
	}: {
		readonly write: (line: string) => void;
		readonly invocation: Invocation;
	},
): Promise<number> {
	try {
		const result = await plan(ctx);
		if (!isAction(result)) {
			// A step's child writes past every writer.
			invocation.flush();
			return await runPlan(result, ctx);
		}
		if (
			dryRun
			&& result.readOnly !== true
			&& result.dryRun !== 'self'
		) {
			for (const line of result.describe(ctx.root)) write(line);
			// A description of no lines ends the action too.
			invocation.flush();
			return 0;
		}
		const code = await result.run(ctx);
		invocation.flush();
		return code;
	} catch (error) {
		// Any `Exit` drops the line, a cancel's and an `Exit(n)` alike.
		if (!(error instanceof Exit)) invocation.flush();
		throw error;
	}
}
