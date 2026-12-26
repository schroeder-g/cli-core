import { Text } from 'ink';
import type { ReactNode } from 'react';

import type { Tone } from '../glyphs.ts';
import { useTheme } from '../theme.tsx';

/** A state's glyph alone, in its tone's colour. */
export function StatusIcon({
	tone,
}: {
	readonly tone: Tone;
}): ReactNode {
	const { glyph, color } = useTheme().looks[tone];
	return <Text color={color}>{glyph}</Text>;
}
