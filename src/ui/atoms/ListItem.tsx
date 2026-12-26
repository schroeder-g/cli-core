import { Text } from 'ink';
import type { ReactNode } from 'react';

import { padColumns, visibleText } from '../../core/text.ts';
import { useTheme } from '../theme.tsx';
import { OneRow } from './OneRow.tsx';

/** The blank that holds the cells of `glyph`. */
const blank = (glyph: string): string =>
	padColumns('', Bun.stringWidth(glyph));

/**
 * One option of a list, on one row: the pointer or its blank, the
 * `done` glyph or its blank, the label, then a dim description.
 * `pointed` is the row the pointer is on; `selected` is a chosen one. A
 * list that selects passes `selected={false}` on its other rows: left
 * out, a row holds no cells for the glyph. The pointed row reads bold
 * in the pointer's colour and a disabled one is dim. A hidden character
 * in the text, a newline say, is escaped. Cut at `width` or else at the
 * edge.
 */
export function ListItem({
	label,
	description,
	pointed = false,
	selected,
	disabled = false,
	width,
}: {
	readonly label: string;
	readonly description?: string;
	readonly pointed?: boolean;
	readonly selected?: boolean;
	readonly disabled?: boolean;
	readonly width?: number;
}): ReactNode {
	const { pointer, looks } = useTheme();
	const { glyph, color } = looks.done;
	return (
		<OneRow width={width}>
			<Text
				bold={pointed}
				color={pointed ? pointer.color : undefined}
				dimColor={disabled}
				wrap='truncate-end'
			>
				{`${pointed ? pointer.glyph : blank(pointer.glyph)} `}
				{selected === undefined ? null : (
					<>
						<Text color={color}>
							{selected ? glyph : blank(glyph)}
						</Text>{' '}
					</>
				)}
				{visibleText(label)}
				{description === undefined ? null : (
					<Text dimColor>{`  ${visibleText(description)}`}</Text>
				)}
			</Text>
		</OneRow>
	);
}
