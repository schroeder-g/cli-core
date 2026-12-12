import { text } from '@optique/core/message';
import type { NonEmptyString } from '@optique/core/nonempty';
import type { Suggestion } from '@optique/core/parser';
import type { ValueParser } from '@optique/core/valueparser';

import type { Awaitable } from '../core/command.ts';
import { askedFlags, suggesting } from '../core/surroundings.ts';
import type { Surroundings } from '../core/surroundings.ts';
import { visibleText } from '../core/text.ts';
import {
	answeredWithin,
	LONGEST_OFFERED,
	MOST_OFFERED,
	offerable,
} from './answered.ts';

const DEFAULT_WORD_METAVAR = 'WORD';

const GRAPHEMES = new Intl.Segmenter(undefined, {
	granularity: 'grapheme',
});

/** A word a source offers, what it is, and the cells a picker shows. */
export interface Offer {
	readonly word: string;
	readonly description?: string;
	readonly cells?: readonly string[];
}

/** The surroundings a source is asked in, and the word typed so far. */
export interface OfferRequest extends Surroundings {
	/** What completion completes; empty where nothing is typed. */
	readonly prefix: string;
}

/**
 * The words a source offers in `scope`, by `around.deadline`; a bare
 * string is a word with no description.
 */
export type OfferSource<S = void> = (
	scope: S,
	around: OfferRequest,
) => Awaitable<Iterable<string | Offer>>;

/**
 * `description` as the terminal may show it on one line, cut before
 * the grapheme whose escape would pass 200 code points.
 */
function describedWithin(description: string): string {
	let kept = '';
	let points = 0;
	for (const { segment } of GRAPHEMES.segment(description)) {
		const shown = visibleText(segment);
		points += Array.from(shown).length;
		if (points > LONGEST_OFFERED) break;
		kept += shown;
	}
	return kept;
}

function suggestionOf(offer: string | Offer): Suggestion | undefined {
	const { word, description = '' } =
		typeof offer === 'string' ? { word: offer } : offer;
	if (!offerable(word)) return undefined;
	const described = describedWithin(description);
	return described === ''
		? { kind: 'literal', text: word }
		: { kind: 'literal', text: word, description: [text(described)] };
}

/**
 * A value parser's `suggest` over `source`, asked in the run's
 * surroundings by their deadline: a source that throws or is late
 * offers nothing. Only one printable word of at most 200 code points is
 * offered, at most 200 of them, and each description is escaped onto
 * one line and cut at 200 code points.
 */
export function offering(
	source: OfferSource,
): (prefix: string) => AsyncIterable<Suggestion> {
	return async function* (prefix) {
		if (askedFlags()) return;
		const { around, end } = suggesting();
		try {
			yield* await answeredWithin(
				around,
				async () =>
					Iterator.from(await source(undefined, { ...around, prefix }))
						.map(suggestionOf)
						.filter(suggestion => suggestion !== undefined)
						.take(MOST_OFFERED)
						.toArray(),
				[],
			);
		} finally {
			end();
		}
	};
}

export interface ChoiceWordOptions {
	/** `WORD` by default. */
	readonly metavar?: NonEmptyString;
}

/** One word, any word, completed by what `source` offers. */
export const choiceWord = (
	source: OfferSource,
	{ metavar = DEFAULT_WORD_METAVAR }: ChoiceWordOptions = {},
): ValueParser<'async', string> => ({
	mode: 'async',
	metavar,
	placeholder: '',
	parse: async input => ({ success: true, value: input }),
	format: value => value,
	suggest: offering(source),
});
