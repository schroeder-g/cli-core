import { visibleText } from '../core/text.ts';
import type { Kept, PickRow } from './PickView.tsx';

/** What a matched character adds when it follows the one before it. */
const RUN = 4;

/** What a matched character adds when it opens the text. */
const HEAD = 2;

/** What a matched character adds when it opens a word. */
const WORD = 1;

/** What a match adds when it takes the whole text. */
const WHOLE = 1;

/** What each character between two matched ones takes off. */
const GAP = 1;

const NONE = Number.NEGATIVE_INFINITY;

const LETTER = /[\p{L}\p{N}]/u;

/** How well a query matches a text, and where. */
export interface FuzzyMatch {
	/** Higher is better; comparable between texts of one query. */
	readonly score: number;
	/**
	 * Where each character of the query matched: indices into the text
	 * it was given, in UTF-16 units, each the start of a character.
	 */
	readonly at: readonly number[];
}

/**
 * A text made ready to be searched: where each character starts, its
 * lower case, and what a match there adds for where it stands.
 */
interface Searched {
	readonly from: readonly number[];
	readonly lower: readonly string[];
	readonly standing: readonly number[];
}

/**
 * Each character of `text` in lower case. The lower case is the whole
 * text's, as a substring search has it, so a letter whose lower case
 * depends on its place, a final sigma say, reads as it does there;
 * where lowering moves a position, each character is lowered alone.
 */
function lowerOf(text: string): string[] {
	const whole = text.toLowerCase();
	if (whole.length !== text.length)
		return Array.from(text, char => char.toLowerCase());
	let from = 0;
	return Array.from(text, char => {
		from += char.length;
		return whole.slice(from - char.length, from);
	});
}

function searched(text: string): Searched {
	const chars = Array.from(text);
	const letters = chars.map(char => LETTER.test(char));
	let from = 0;
	return {
		from: chars.map(char => {
			from += char.length;
			return from - char.length;
		}),
		lower: lowerOf(text),
		standing: letters.map((letter, at) => {
			if (at === 0) return HEAD;
			return letter && letters[at - 1] === false ? WORD : 0;
		}),
	};
}

/** Whether `lower` holds `sought` in order at all. */
function holds(
	sought: readonly string[],
	lower: readonly string[],
): boolean {
	let nth = 0;
	for (let at = 0; at < lower.length && nth < sought.length; at++)
		if (lower[at] === sought[nth]) nth++;
	return nth === sought.length;
}

/** The best way `text` holds `sought` in order, or undefined. */
function aligned(
	sought: readonly string[],
	{ from, lower, standing }: Searched,
): FuzzyMatch | undefined {
	const count = lower.length;
	if (sought.length === 0) return { score: 0, at: [] };
	if (!holds(sought, lower)) return undefined;

	// best[i]: the best score of the query so far with its last character
	// at i. came[nth * count + i]: where the character before it stood.
	let best = new Float64Array(count);
	let next = new Float64Array(count);
	const came = new Int32Array(sought.length * count);
	for (let nth = 0; nth < sought.length; nth++) {
		const char = sought[nth];
		// The best start of a gap: best[k] + GAP * k, over k two or more
		// back.
		let apart = NONE;
		let apartAt = -1;
		for (let at = 0; at < count; at++) {
			if (nth > 0 && at >= 2) {
				const reach = (best[at - 2] ?? NONE) + GAP * (at - 2);
				if (reach > apart) {
					apart = reach;
					apartAt = at - 2;
				}
			}
			if (lower[at] !== char) {
				next[at] = NONE;
				continue;
			}
			const together =
				nth === 0 ? 0 : at === 0 ? NONE : (best[at - 1] ?? NONE) + RUN;
			const gapped = nth === 0 ? NONE : apart - GAP * (at - 1);
			next[at] = Math.max(together, gapped) + (standing[at] ?? 0);
			came[nth * count + at] = together >= gapped ? at - 1 : apartAt;
		}
		[best, next] = [next, best];
	}
	let place = 0;
	for (let at = 1; at < count; at++)
		if ((best[at] ?? NONE) > (best[place] ?? NONE)) place = at;
	const score = best[place] ?? NONE;
	const at: number[] = [];
	for (let nth = sought.length - 1; nth >= 0; nth--) {
		at.unshift(from[place] ?? 0);
		place = came[nth * count + place] ?? 0;
	}
	return {
		score: sought.length === count ? score + WHOLE : score,
		at,
	};
}

/**
 * The best way `text` holds the characters of `query` in order, case
 * aside, or undefined where it does not hold them. A matched character
 * scores 4 when it follows the one matched before it, 2 when it opens
 * the text and 1 when it opens a word, each character between two
 * matched ones costs 1, and a match that takes the whole text scores 1
 * more, so a text equal to the query ranks above one it opens. Of the
 * alignments that score best, one is taken, the same every time. An
 * empty query matches every text with score 0.
 */
export const fuzzyMatch = (
	query: string,
	text: string,
): FuzzyMatch | undefined => aligned(lowerOf(query), searched(text));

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
		text: searched(visibleText(cells[0] ?? word)),
	}));
	return query => {
		const sought = lowerOf(query);
		const found = texts.flatMap(({ word, text }) => {
			const match = aligned(sought, text);
			return match === undefined ? [] : [{ word, ...match }];
		});
		const order = found
			.toSorted((a, b) => b.score - a.score)
			.map(({ word }) => word);
		return {
			words: new Set(order),
			order,
			marks: new Map(found.map(({ word, at }) => [word, at])),
		};
	};
};
