import { Box, useWindowSize } from 'ink';
import type { ReactNode } from 'react';

import { Hints } from './atoms/Hints.tsx';
import { Notice } from './atoms/Notice.tsx';
import { OneLine } from './atoms/OneLine.tsx';
import { Title } from './atoms/Title.tsx';
import type { Hint } from './hints.ts';
import { KeyHelp } from './molecules/KeyHelp.tsx';

/** Below this many rows a frame drops the gaps between its parts. */
const COMPACT_BELOW = 14;

/** The title, the notice, the hints and the line the cursor rests on. */
const CHROME_ROWS = 4;

export interface FrameProps {
	readonly title: string;
	readonly sub?: string;
	/** One row under the title, a `QueryLine` say. */
	readonly bar?: ReactNode;
	/** The row above the hints, kept whether or not it says anything. */
	readonly notice?: string;
	readonly hints: readonly Hint[];
	/** The ? list, drawn in place of the body while it is open. */
	readonly help?: readonly Hint[] | false;
	/** The body, handed the rows the rest of the frame leaves it. */
	readonly children: (rows: number) => ReactNode;
}

/**
 * A screen within the terminal's height: its title, a bar, the body,
 * the notice and the hints, each but the body one row, with a gap
 * between them on a terminal tall enough.
 */
export function Frame({
	title,
	sub,
	bar,
	notice,
	hints,
	help = false,
	children,
}: FrameProps): ReactNode {
	const { rows: height } = useWindowSize();
	const barred = bar !== undefined;
	const gap = height < COMPACT_BELOW ? 0 : 1;
	const rows = Math.max(
		0,
		height - CHROME_ROWS - (barred ? 1 : 0) - gap * (barred ? 3 : 2),
	);
	return (
		<Box
			flexDirection='column'
			height={Math.max(1, height - 1)}
			overflow='hidden'
		>
			<OneLine>
				<Title
					name={title}
					sub={sub}
				/>
			</OneLine>
			{barred ? (
				<Box
					marginTop={gap}
					flexShrink={0}
				>
					<OneLine>{bar}</OneLine>
				</Box>
			) : null}
			<Box
				flexDirection='column'
				marginTop={gap}
				flexShrink={1}
				overflow='hidden'
			>
				{help === false ? children(rows) : <KeyHelp keys={help} />}
			</Box>
			<Box
				flexDirection='column'
				marginTop={gap}
				flexShrink={0}
			>
				<OneLine>
					<Notice text={notice} />
				</OneLine>
				<OneLine>
					<Hints hints={hints} />
				</OneLine>
			</Box>
		</Box>
	);
}
