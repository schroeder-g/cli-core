import { visibleText } from '../core/text.ts';
import type { Kept, PickRow } from './PickView.tsx';

/** What a matched character adds when it follows the one before it. */
const RUN = 4;

/** What a matched character adds when it opens the text. */
const HEAD = 2;

/** What a matched character adds when it opens a word. */
const WORD = 1;

/** What each character between two matched ones takes off. */
const GAP = 1;

const NONE = Number.NEGATIVE_INFINITY;

const LETTER = /[\p{L}\p{N}]/u;

/** How well a query matches a text, and where. */
export interface FuzzyMatch {
	/** Higher is better; comparable between texts of one query. */
	readonly score: number;
	/** Where each character of the query matched, as indices of the text. */
	readonly at: readonly number[];
}

/** One character of a text: where it starts, and its lower case. */
interface Char {
	readonly from: number;
	readonly lower: string;
	readonly letter: boolean;
}

function charsOf(text: string): Char[] {
	const chars: Char[] = [];
	let from = 0;
	for (const char of text) {
		chars.push({
			from,
			lower: char.toLowerCase(),
			letter: LETTER.test(char),
		});
		from += char.length;
	}
	return chars;
}

/** What a match at `at` adds for where it stands in the text. */
const standing = (chars: readonly Char[], at: number): number => {
	if (at === 0) return HEAD;
	return chars[at]?.letter === true && chars[at - 1]?.letter === false
		? WORD
		: 0;
};

/**
 * The best way `text` holds the characters of `query` in order, case
 * aside, or undefined where it does not hold them. A matched character
 * scores 4 when it follows the one matched before it, 2 when it opens
 * the text and 1 when it opens a word, and each character between two
 * matched ones costs 1; of two alignments that score alike, the
 * earlier is taken. An empty query matches every text with score 0.
 */
export function fuzzyMatch(
	query: string,
	text: string,
): FuzzyMatch | undefined {
	const sought = Array.from(query, char => char.toLowerCase());
	const chars = charsOf(text);
	if (sought.length > chars.length) return undefined;

	// best[i]: the best score of the query so far with its last character
	// at i. from[j][i]: where the character before it stood.
	let best: number[] = chars.map(() => 0);
	const from: number[][] = [];
	for (const [nth, char] of sought.entries()) {
		const next: number[] = [];
		const came: number[] = [];
		// The best start of a gap: best[k] + GAP * k, over k two or more
		// back.
		let apart = NONE;
		let apartAt = -1;
		for (const [at, { lower }] of chars.entries()) {
			const before = at - 2;
			const reach = (best[before] ?? NONE) + GAP * before;
			if (nth > 0 && reach > apart) {
				apart = reach;
				apartAt = before;
			}
			const together = nth === 0 ? 0 : (best[at - 1] ?? NONE) + RUN;
			const gapped = nth === 0 ? NONE : apart - GAP * (at - 1);
			const prior = Math.max(together, gapped);
			next.push(
				lower === char && prior > NONE
					? prior + standing(chars, at)
					: NONE,
			);
			came.push(together >= gapped ? at - 1 : apartAt);
		}
		best = next;
		from.push(came);
	}
	if (sought.length === 0) return { score: 0, at: [] };

	const score = Math.max(...best);
	if (score === NONE) return undefined;
	const at: number[] = [];
	let place = best.indexOf(score);
	for (let nth = sought.length - 1; nth >= 0; nth--) {
		at.unshift(chars[place]?.from ?? 0);
		place = from[nth]?.[place] ?? 0;
	}
	return { score, at };
}

/**
 * A `keptBy` that keeps the rows whose first cell, as drawn, holds the
 * query's characters in order, case aside: best match first, rows that
 * score alike in their given order, each with the characters it
 * matched. A row with no cell is matched by its word.
 */
export const fuzzyKept = (
	rows: readonly PickRow[],
): ((query: string) => Kept) => {
	const texts = rows.map(({ word, cells }) => ({
		word,
		text: visibleText(cells[0] ?? word),
		marked: cells.length > 0,
	}));
	return query => {
		const found = texts.flatMap(({ word, text, marked }) => {
			const match = fuzzyMatch(query, text);
			return match === undefined ? [] : [{ word, marked, ...match }];
		});
		const order = found
			.toSorted((a, b) => b.score - a.score)
			.map(({ word }) => word);
		return {
			words: new Set(order),
			order,
			marks: new Map(
				found.flatMap(({ word, marked, at }) =>
					marked ? [[word, at] as const] : [],
				),
			),
		};
	};
};
