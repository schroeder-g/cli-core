/** The width a formatted size is right-aligned in: `1023.9 MB`. */
const SIZE_WIDTH = 9;

/** A character a terminal acts on or does not show. */
const HIDDEN =
	/^[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]$/u;

const EMOJI = /\p{RGI_Emoji}/gv;

/**
 * An emoji character outside ASCII, which U+FE0E draws as text; the
 * ASCII ones, digits, `#` and `*`, draw as text without it.
 */
const PICTURED = /^[\p{Emoji}--[\0-\x7f]]$/v;

const TEXT_PRESENTATION = '\ufe0e';

/** Whether `char` is a C0 control character or DEL. */
export const isControl = (char: string): boolean => {
	const code = char.charCodeAt(0);
	return code < 0x20 || code === 0x7f;
};

/** `char` as the text `\xNN`. */
export const hexEscape = (char: string): string =>
	`\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`;

const codePointEscape = (char: string): string =>
	`\\u{${(char.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}}`;

/** The UTF-16 offsets of `text` that an emoji sequence covers. */
function emojiUnits(text: string): Set<number> {
	const inside = new Set<number>();
	for (const { index, 0: emoji } of text.matchAll(EMOJI))
		for (let at = index; at < index + emoji.length; at++)
			inside.add(at);
	return inside;
}

/**
 * `text` with every character a terminal acts on or does not show
 * written by `escape`, but those of `keep`: a control, a format
 * character such as a bidi override or a zero-width space, a lone
 * surrogate, a line or paragraph separator, and a default-ignorable
 * character. A joiner, a variation selector or a tag that belongs to
 * an emoji stays, as does U+FE0E after an emoji character outside
 * ASCII, so the emoji draws as it should.
 */
export function escapeHidden(
	text: string,
	escape: (char: string) => string,
	keep: readonly string[] = [],
): string {
	const emoji = emojiUnits(text);
	const chars = Array.from(text);
	let unit = 0;
	return chars
		.map((char, at) => {
			const shown =
				keep.includes(char)
				|| !HIDDEN.test(char)
				|| emoji.has(unit)
				|| (char === TEXT_PRESENTATION
					&& PICTURED.test(chars[at - 1] ?? ''));
			unit += char.length;
			return shown ? char : escape(char);
		})
		.join('');
}

/**
 * Whether `word` is a dry run's stand-in for a value it never read,
 * `<what>`.
 */
export const isPlaceholder = (word: string): boolean =>
	/^<[^<>]+>$/.test(word);

/**
 * The widest of `items` by `text`, in the columns a terminal draws it
 * in: a CJK character or an emoji takes two, a combining mark none;
 * 0 for none.
 */
export const widthOf = <T>(
	items: readonly T[],
	text: (item: T) => string,
): number =>
	items.reduce(
		(width, item) => Math.max(width, Bun.stringWidth(text(item))),
		0,
	);

/**
 * `text` padded with spaces to `width` terminal columns, as `widthOf`
 * counts them; a wider text as it is.
 */
export const padColumns = (text: string, width: number): string =>
	text + ' '.repeat(Math.max(0, width - Bun.stringWidth(text)));

/** The first line of `text`, trimmed: one line of a report. */
export const firstLine = (text: string): string =>
	text.trim().split('\n')[0] ?? '';

/**
 * The last line of `text`, trimmed: a tool's reason, as it printed it
 * last.
 */
export const lastLine = (text: string): string =>
	text.trim().split('\n').at(-1) ?? '';

/**
 * `text` as the terminal may show it, so it can neither drive the
 * terminal nor hide or reorder what it shows: every hidden character
 * that `escapeHidden` finds but those of `keep` written out, a C0
 * control or DEL as `\xNN` and any other as `\u{NNNN}`, its code point
 * in hex, as a JavaScript string reads it back.
 */
export const visibleText = (
	text: string,
	keep: readonly string[] = [],
): string =>
	escapeHidden(
		text,
		char => (isControl(char) ? hexEscape(char) : codePointEscape(char)),
		keep,
	);

/** A size in the unit that reads best. */
function formatBytes(bytes: number): string {
	const units = ['B', 'kB', 'MB', 'GB'];
	let size = bytes;
	let unit = 0;
	while (size >= 1024 && unit < units.length - 1) {
		size /= 1024;
		unit++;
	}
	return `${unit === 0 ? size : size.toFixed(1)} ${units[unit]}`;
}

/**
 * Rows of a name padded to the widest, its size right-aligned, then the
 * rest.
 */
export const sizeRows = (
	rows: readonly {
		readonly name: string;
		readonly bytes: number;
		readonly rest: string;
	}[],
): string[] => {
	const width = widthOf(rows, ({ name }) => name);
	return rows.map(
		({ name, bytes, rest }) =>
			`${padColumns(name, width)}  ${formatBytes(bytes).padStart(SIZE_WIDTH)}  ${rest}`,
	);
};
