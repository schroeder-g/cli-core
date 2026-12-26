import { Text, useAnimation, useIsScreenReaderEnabled } from 'ink';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { ExternalStore } from '../../core/store.ts';
import { useStore } from '../hooks/useStore.ts';
import { useTheme } from '../theme.tsx';
import { StatusIcon } from './StatusIcon.tsx';

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

const INTERVAL = 80;

interface Shared {
	/** The frame every turning spinner draws. */
	readonly frame: number;
	/** The spinner whose ticks move the frame on. */
	readonly ticker: symbol | undefined;
}

/**
 * One frame for every turning spinner. Ink counts a spinner's ticks
 * from its own mount, so one alone ticks for all of them.
 */
class SpinnerClock extends ExternalStore<Shared> {
	readonly #turning = new Set<symbol>();

	/** Adds a spinner; the function returned takes it out again. */
	readonly join = (spinner: symbol): (() => void) => {
		this.#turning.add(spinner);
		this.#show(this.snapshot().frame);
		return () => {
			this.#turning.delete(spinner);
			this.#show(this.snapshot().frame);
		};
	};

	readonly advance = (): void => {
		this.#show(this.snapshot().frame + 1);
	};

	#show(frame: number): void {
		const [ticker] = this.#turning;
		this.publish({ frame, ticker });
	}
}

const clock = new SpinnerClock({ frame: 0, ticker: undefined });

function Turning(): ReactNode {
	const { color } = useTheme().looks.busy;
	const [self] = useState(() => Symbol('spinner'));
	const { frame, ticker } = useStore(clock);
	useEffect(() => clock.join(self), [self]);
	const { frame: ticks } = useAnimation({
		interval: INTERVAL,
		isActive: ticker === self,
	});
	useEffect(() => {
		if (ticks > 0) clock.advance();
	}, [ticks]);
	return <Text color={color}>{FRAMES[frame % FRAMES.length]}</Text>;
}

/**
 * A turning mark, every one on a screen at the same frame. `animate` is
 * on by default; off, it is the `busy` tone's glyph, still. Under a
 * screen reader it draws nothing and does not turn.
 */
export function Spinner({
	animate = true,
}: {
	readonly animate?: boolean;
}): ReactNode {
	if (useIsScreenReaderEnabled()) return null;
	return animate ? <Turning /> : <StatusIcon tone='busy' />;
}
