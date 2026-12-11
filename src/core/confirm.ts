import type { Context } from './command.ts';
import { Refusal } from './errors.ts';
import { interactive } from './terminal.ts';

/**
 * Asks before something that cannot be undone: off a terminal, as
 * `interactive` judges it, `yes` is the only answer, the run's `--yes`
 * unless the caller passes its own, and on one the developer types
 * `word`; anything else is a Refusal saying `untouched`. A dry run
 * undoes nothing, so it asks nothing.
 */
export async function confirmed(
	ctx: Context,
	{
		yes = ctx.yes,
		what,
		word,
		untouched,
	}: {
		readonly yes?: boolean;
		/** What would happen, as the question names it. */
		readonly what: string;
		readonly word: string;
		/** What the refusal says was left as it is. */
		readonly untouched: string;
	},
): Promise<void> {
	if (yes || ctx.dryRun) return;
	if (!interactive(ctx))
		throw new Refusal(`${what} needs --yes off a terminal`);
	const answer = await ctx.prompt(`Type ${word} to ${what}: `);
	if (answer !== word)
		throw new Refusal(
			`${JSON.stringify(answer)} is not ${word}; ${untouched}`,
		);
}
