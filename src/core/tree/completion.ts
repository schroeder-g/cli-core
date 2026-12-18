import { fluent } from '@optique/core/modifiers';
import type { FluentParser } from '@optique/core/modifiers';
import type {
	Mode,
	Parser,
	ParserContext,
	Suggestion,
} from '@optique/core/parser';

import { overriding } from '../../args/copy.ts';
import { askingFlags, requestDeadline } from '../surroundings.ts';

const LONG = '--';

const offered = (
	suggestions: readonly Suggestion[],
): ReadonlySet<string> =>
	new Set(
		suggestions.flatMap(suggestion =>
			suggestion.kind === 'literal' ? [suggestion.text] : [],
		),
	);

/**
 * Whether `prefix` completes to every flag: a lone dash, which Optique
 * answers with the short names alone, or nothing at all where no
 * command, argument or value is offered, which it answers with none.
 * Words left unparsed mean an option waits for its value.
 */
const wantsFlags = <S>(
	context: ParserContext<S>,
	prefix: string,
	suggestions: readonly Suggestion[],
): boolean =>
	context.buffer.length === 0
	&& (prefix === '-' || (prefix === '' && suggestions.length === 0));

const unseen = (
	flags: readonly Suggestion[],
	suggestions: readonly Suggestion[],
): Suggestion[] => {
	const seen = offered(suggestions);
	return flags.filter(
		flag => flag.kind === 'literal' && !seen.has(flag.text),
	);
};

/**
 * `suggestions` as far as they come by the completion request's
 * deadline, those yielded by then kept; all of them outside a request.
 */
async function* bounded(
	suggestions: AsyncIterable<Suggestion> | Iterable<Suggestion>,
): AsyncIterable<Suggestion> {
	const deadline = requestDeadline();
	if (
		deadline === undefined
		|| !(Symbol.asyncIterator in suggestions)
	) {
		yield* suggestions;
		return;
	}
	const iterator = suggestions[Symbol.asyncIterator]();
	let timer: Timer | undefined;
	// A timer even past the deadline, so what is ready by then still comes.
	const late = new Promise<undefined>(resolve => {
		timer = setTimeout(resolve, Math.max(0, deadline - Date.now()));
	});
	try {
		for (;;) {
			const step = await Promise.race([iterator.next(), late]);
			if (step === undefined) {
				void iterator.return?.().catch(() => {});
				return;
			}
			if (step.done === true) return;
			yield step.value;
		}
	} finally {
		clearTimeout(timer);
	}
}

/**
 * `parser`, completing the flags of the command its words reach on a
 * lone dash, long names included, and on an empty word where nothing
 * else is offered; never while an option waits for its value.
 */
export function offeringFlags<M extends Mode, T, S>(
	parser: FluentParser<M, T, S>,
): FluentParser<M, T, S> {
	const inner: Parser<M, T, S> = parser;
	const suggest =
		inner.mode === 'sync'
			? function* (
					context: ParserContext<S>,
					prefix: string,
				): Iterable<Suggestion> {
					const suggestions = [
						...(inner.suggest(context, prefix) as Iterable<Suggestion>),
					];
					yield* suggestions;
					if (!wantsFlags(context, prefix, suggestions)) return;
					yield* unseen(
						askingFlags(() => [
							...(inner.suggest(context, LONG) as Iterable<Suggestion>),
						]),
						suggestions,
					);
				}
			: async function* (
					context: ParserContext<S>,
					prefix: string,
				): AsyncIterable<Suggestion> {
					const suggestions = await Array.fromAsync(
						bounded(inner.suggest(context, prefix)),
					);
					yield* suggestions;
					if (!wantsFlags(context, prefix, suggestions)) return;
					yield* unseen(
						await askingFlags(() =>
							Array.fromAsync(bounded(inner.suggest(context, LONG))),
						),
						suggestions,
					);
				};
	return fluent(
		overriding(inner, { suggest } as Partial<Parser<M, T, S>>),
	);
}
