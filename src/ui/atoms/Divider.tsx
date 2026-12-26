import { Text } from 'ink';
import type { ReactNode } from 'react';

import { padColumns, visibleText } from '../../core/text.ts';
import { cellsOf, OneRow } from './OneRow.tsx';

const LINE = '─';

/** The first of `text` that `width` columns hold, `…` where it is cut. */
function cut(text: string, width: number): string {
	if (Bun.stringWidth(text) <= width) return text;
	let kept = '';
	for (const { segment } of new Intl.Segmenter().segment(text)) {
		if (Bun.stringWidth(kept + segment) >= width) break;
		kept += segment;
	}
	return width > 0 ? `${kept}…` : '';
}

/** `char` repeated over `width` columns, the rest of a wide one blank. */
const ruled = (char: string, width: number): string =>
	padColumns(
		char.repeat(Math.floor(width / Math.max(1, Bun.stringWidth(char)))),
		width,
	);

/**
 * A line `width` columns wide of `char`, `─` unless given, `title`
 * centred on it between blanks; an odd cell goes to the right. A title
 * with no room for the blanks goes without them, at the left, cut where
 * it is wider than the line. An empty title is none, and a hidden
 * character in it, a newline say, is escaped.
 */
export function Divider({
	width,
	title,
	char = LINE,
}: {
	readonly width: number;
	readonly title?: string;
	readonly char?: string;
}): ReactNode {
	const columns = cellsOf(width);
	const shown = visibleText(title ?? '');
	const spaced = shown === '' ? '' : ` ${shown} `;
	const fits = Bun.stringWidth(spaced) <= columns;
	const middle = fits ? spaced : cut(shown, columns);
	const rest = columns - Bun.stringWidth(middle);
	const left = fits ? Math.floor(rest / 2) : 0;
	return (
		<OneRow width={columns}>
			<Text wrap='truncate-end'>
				{ruled(char, left) + middle + ruled(char, rest - left)}
			</Text>
		</OneRow>
	);
}
