import { message, text } from '@optique/core/message';
import type { Message } from '@optique/core/message';
import { withDefault } from '@optique/core/modifiers';
import type { NonEmptyString } from '@optique/core/nonempty';
import type { Mode, Parser } from '@optique/core/parser';
import { argument } from '@optique/core/primitives';
import type { ValueParser } from '@optique/core/valueparser';

import type { Context, Resolver } from '../core/command.ts';
import { appended, pending, resolvedWord } from '../core/resolve.ts';
import type { Pending } from '../core/resolve.ts';
import { surroundingsUntil } from '../core/surroundings.ts';
import { picker } from '../ui/screen.ts';
import type { PickerSpec } from '../ui/screen.ts';
import { overriding } from './copy.ts';
import { choiceWord } from './offers.ts';
import type { OfferSource } from './offers.ts';

const RESOLVED = 'resolved when left out';

const PICKED = 'picked, on a terminal';

export interface ResolvedArgumentOptions<C extends Context> {
	/** Its name in usage and help, over the value parser's. */
	readonly metavar: NonEmptyString;
	readonly description: Message;
	/** Supplies the word when it is left out, before the leaf plans. */
	readonly resolver: Resolver<C>;
	/** What help says of it left out; `resolved when left out` by default. */
	readonly shownAs?: string;
}

/**
 * A positional that, left out, asks `resolver` for its word before the
 * leaf plans, and splices the word after every other: it is the leaf's
 * last positional. Help shows `[METAVAR]` and `[<shownAs>]`.
 */
export function resolvedArgument<M extends Mode, T, C extends Context>(
	parser: ValueParser<M, T>,
	{
		metavar,
		description,
		resolver,
		shownAs = RESOLVED,
	}: ResolvedArgumentOptions<C>,
): Parser<M, T | Pending<T>, unknown> {
	const named =
		parser.metavar === metavar
			? parser
			: overriding(parser, { metavar });
	return withDefault(
		argument(named, { description }),
		() =>
			pending(async ctx => {
				// The run hands every leaf the context its resolvers are typed over.
				const { resolution, value } = await resolvedWord(
					ctx as C,
					resolver,
					metavar,
					named,
				);
				appended(ctx.invocation, resolution);
				return value;
			}),
		{ message: message`${text(shownAs)}` },
	);
}

export interface PickedArgumentOptions<C extends Context> extends Omit<
	PickerSpec<C>,
	'choices'
> {
	readonly metavar: NonEmptyString;
	readonly description: Message;
}

/**
 * A positional completed by `source` on TAB and, left out, picked from
 * it by `picker` before the leaf plans; the picker asks `source` with
 * no deadline, its signal aborting once the pick ends.
 */
export function pickedArgument<C extends Context>(
	source: OfferSource,
	{ metavar, description, ...spec }: PickedArgumentOptions<C>,
): Parser<'async', string | Pending<string>, unknown> {
	return resolvedArgument(choiceWord(source, { metavar }), {
		metavar,
		description,
		resolver: picker<C>({
			...spec,
			choices: (ctx, signal) =>
				source(undefined, {
					...surroundingsUntil(ctx, signal),
					prefix: '',
				}),
		}),
		shownAs: PICKED,
	});
}
