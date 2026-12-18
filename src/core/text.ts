/** Columns of the widest formatted size, `1023.9 MB`. */
const SIZE_WIDTH = 9;

/** A character a terminal acts on or does not show. */
const HIDDEN =
	/^[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]$/u;

const EMOJI = /\p{RGI_Emoji}/gv;

/** An emoji character outside ASCII, which U+FE0E draws as text. */
const PICTURED = /^[\p{Emoji}--[\0-\x7f]]$/v;

const TEXT_PRESENTATION = '\ufe0e';

/** Whether `char` is a C0 control character or DEL. */
// oxlint-disable-next-line four7/function-by-body -- public API: its .d.ts declares a const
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
 * `text` with each character a terminal acts on or does not show,
 * except those in `keep`, written by `escape`. An emoji's own joiners,
 * selectors and tags stay, so the emoji draws as it should.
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

/** The widest of `items` by `text`, in terminal columns; 0 for none. */
export const widthOf = <T>(
	items: readonly T[],
	text: (item: T) => string,
): number =>
	items.reduce(
		(width, item) => Math.max(width, Bun.stringWidth(text(item))),
		0,
	);

/** `text` padded with spaces to `width` terminal columns, never cut. */
export const padColumns = (text: string, width: number): string =>
	text + ' '.repeat(Math.max(0, width - Bun.stringWidth(text)));

/** The first line of `text` once trimmed; empty for blank text. */
export const firstLine = (text: string): string =>
	text.trim().split('\n')[0] ?? '';

/**
 * The last line of `text` once trimmed, where a tool prints its reason;
 * empty for blank text.
 */
export const lastLine = (text: string): string =>
	text.trim().split('\n').at(-1) ?? '';

/**
 * `text` as the terminal may show it: each character `escapeHidden`
 * finds, except those in `keep`, as `\xNN` for a C0 control or DEL,
 * else as `\u{NNNN}`, so the text can neither drive the terminal nor
 * hide.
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
 * Rows of each name padded to the widest, its size right-aligned in B,
 * kB, MB or GB, 1024 apart, then `rest`.
 */
// oxlint-disable-next-line four7/function-by-body -- public API: its .d.ts declares a const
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
