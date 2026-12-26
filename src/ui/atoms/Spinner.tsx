import { Text, useAnimation } from 'ink';
import { useEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { useTheme } from '../theme.tsx';
import { StatusIcon } from './StatusIcon.tsx';

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

const INTERVAL = 80;

/** What redraws each turning spinner. */
const turning = new Set<() => void>();

/**
 * The frame every turning spinner draws. Ink counts a spinner's ticks
 * from its own mount, so two mounted apart would differ by those.
 */
let shared = 0;

const sharedFrame = (): number => shared;

const follow = (redraw: () => void): (() => void) => {
	turning.add(redraw);
	return () => {
		turning.delete(redraw);
		if (turning.size === 0) shared = 0;
	};
};

/** Moves every spinner on, once however many tick in one interval. */
function advance(): void {
	const next = Math.floor(performance.now() / INTERVAL);
	if (next === shared) return;
	shared = next;
	for (const redraw of turning) redraw();
}

function Turning(): ReactNode {
	const { color } = useTheme().looks.busy;
	const { frame } = useAnimation({ interval: INTERVAL });
	useEffect(() => {
		if (frame > 0) advance();
	}, [frame]);
	const drawn = useSyncExternalStore(follow, sharedFrame, sharedFrame);
	return <Text color={color}>{FRAMES[drawn % FRAMES.length]}</Text>;
}

/**
 * A turning mark, every one on a screen at the same frame. With
 * `animate` off it is the `busy` tone's glyph, still.
 */
export function Spinner({
	animate = true,
}: {
	readonly animate?: boolean;
}): ReactNode {
	return animate ? <Turning /> : <StatusIcon tone='busy' />;
}
