import { Text } from 'ink';
import type { ReactNode } from 'react';

import { padColumns } from '../../core/text.ts';
import type { Tone } from '../glyphs.ts';
import { useTheme } from '../theme.tsx';

/** A state's glyph and its name, coloured by tone, padded to `width`. */
export function Status({
	tone,
	label,
	width = 0,
}: {
	readonly tone: Tone;
	readonly label: string;
	readonly width?: number;
}): ReactNode {
	const { glyph, color } = useTheme().looks[tone];
	return (
		<Text color={color}>{`${glyph} ${padColumns(label, width)}`}</Text>
	);
}
