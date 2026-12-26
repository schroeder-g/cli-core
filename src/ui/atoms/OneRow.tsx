import { Box } from 'ink';
import type { ReactNode } from 'react';

/*
 * Ink types `maxWidth` as a number and hands it to Yoga as it comes,
 * which reads a percentage of the parent too.
 */
const PARENT = '100%' as unknown as number;

/** `width` in whole cells; none for a negative one or no finite number. */
export const cellsOf = (width: number): number =>
	Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 0;

/**
 * One row that a short column cannot squeeze out. Given a `width`, it
 * holds it beside its siblings, up to its parent's.
 */
export function OneRow({
	width,
	children,
}: {
	readonly width?: number | undefined;
	readonly children: ReactNode;
}): ReactNode {
	return (
		<Box
			minHeight={1}
			{...(width === undefined
				? {}
				: { width: cellsOf(width), flexShrink: 0, maxWidth: PARENT })}
		>
			{children}
		</Box>
	);
}
