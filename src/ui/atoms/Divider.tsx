import { Text } from 'ink';
import type { ReactNode } from 'react';

import { padColumns } from '../../core/text.ts';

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
 * A line `width` columns wide, `title` centred on it between blanks; an
 * odd cell goes to the right. A title with no room for the blanks goes
 * without them, at the left, cut where it is wider than the line.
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
	const columns = Math.max(0, Math.floor(width));
	const spaced = title === undefined ? '' : ` ${title} `;
	const fits = Bun.stringWidth(spaced) <= columns;
	const middle = fits ? spaced : cut(title ?? '', columns);
	const rest = columns - Bun.stringWidth(middle);
	const left = fits ? Math.floor(rest / 2) : 0;
	return (
		<Text wrap='truncate-end'>
			{ruled(char, left) + middle + ruled(char, rest - left)}
		</Text>
	);
}
