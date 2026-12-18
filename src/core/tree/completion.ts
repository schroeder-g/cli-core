import { object } from '@optique/core/constructs';
import { bash, fish, nu, pwsh, zsh } from '@optique/core/completion';
import { fluent, multiple, optional } from '@optique/core/modifiers';
import type { FluentParser } from '@optique/core/modifiers';
import type {
	Mode,
	Parser,
	ParserContext,
	Suggestion,
} from '@optique/core/parser';
import { argument, command } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import { overriding } from '../../args/copy.ts';
import { COMPLETION } from '../argv.ts';
import { doc } from '../command.ts';
import type { CommandParser, Context } from '../command.ts';
import { declareEffects } from '../effects.ts';
import { askingFlags, requestDeadline } from '../surroundings.ts';

const LONG = '--';

// Optique builds its completion command inside a run and exports none
// of it: these are its shells and its page's words, held to that page
// by a test.
const COMPLETION_SHELLS = [bash, fish, nu, pwsh, zsh].map(
	({ name }) => name,
);

const COMPLETION_DESCRIPTION =
	'Generate shell completion script or provide completions.';

const COMPLETION_SHELL = `Shell type (${COMPLETION_SHELLS.join(', ')}). Generate completion script when used alone, or provide completions when followed by arguments.`;

const COMPLETION_ARGS =
	"Command line arguments for completion suggestions (used by shell integration; you usually don't need to provide this).";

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

export const completionStandIn = <
	C extends Context,
>(): CommandParser<C> => {
	const standIn = command(
		COMPLETION,
		object({
			shell: optional(
				argument(string({ metavar: 'SHELL' }), {
					description: doc(COMPLETION_SHELL),
				}),
			),
			args: multiple(
				argument(string({ metavar: 'ARG' }), {
					description: doc(COMPLETION_ARGS),
				}),
			),
		}),
		{ description: doc(COMPLETION_DESCRIPTION) },
	);
	declareEffects(standIn, {});
	return standIn as unknown as CommandParser<C>;
};
