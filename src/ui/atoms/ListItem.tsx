import { Box, Text } from 'ink';
import type { ReactNode } from 'react';

import { padColumns } from '../../core/text.ts';
import { useTheme } from '../theme.tsx';

/** The blank that holds the cells of `glyph`. */
const blank = (glyph: string): string =>
	padColumns('', Bun.stringWidth(glyph));

/**
 * One option of a list, on one row: the pointer or its blank, the
 * `done` glyph or its blank when the list selects (`selected` given),
 * the label, then a dim description. The pointed row takes the
 * pointer's colour and a disabled one is dim. Cut at `width` or else at
 * the edge.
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
		<Box {...(width === undefined ? {} : { width, flexShrink: 0 })}>
			<Text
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
				{label}
				{description === undefined ? null : (
					<Text dimColor>{`  ${description}`}</Text>
				)}
			</Text>
		</Box>
	);
}
