import { messageOf, Refusal } from '../core/errors.ts';
import type { Streams } from '../core/streams.ts';
import { OFF_TERMINAL, terminalStreams } from './streams.ts';

/**
 * Expects `pending` to reject with a `Refusal` whose message holds each
 * of `texts`, and answers it; anything else fails, under any runner.
 */
export async function refused(
	pending: Promise<unknown>,
	...texts: readonly string[]
): Promise<Refusal> {
	const outcome = await pending.then(
		() => ({ rejected: false as const }),
		(error: unknown) => ({ rejected: true as const, error }),
	);
	if (!outcome.rejected)
		throw new Error('expected a Refusal, but the run resolved');
	const { error } = outcome;
	if (!(error instanceof Refusal))
		throw new Error(
			`expected a Refusal, but the run threw ${error instanceof Error ? `${error.name}: ` : ''}${messageOf(error)}`,
		);
	for (const text of texts)
		if (!error.message.includes(text))
			throw new Error(
				`the Refusal does not hold ${JSON.stringify(text)}: ${error.message}`,
			);
	return error;
}

/**
 * Runs `act` over each stream alone off a terminal, in `OFF_TERMINAL`'s
 * order; each run must refuse as `refused` expects. Answers the
 * refusals.
 */
export async function refusedOffTerminal(
	act: (streams: Streams) => Promise<unknown>,
	...texts: readonly string[]
): Promise<readonly Refusal[]> {
	const refusals: Refusal[] = [];
	for (const leg of OFF_TERMINAL)
		refusals.push(
			await refused(
				act(terminalStreams({ piped: [leg] })),
				...texts,
			).catch((error: unknown) => {
				throw new Error(
					`with ${leg} off a terminal: ${messageOf(error)}`,
				);
			}),
		);
	return refusals;
}
