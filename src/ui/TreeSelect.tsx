import { Box } from 'ink';
import { memo } from 'react';
import type { ReactNode } from 'react';

import { padColumns } from '../core/text.ts';
import { ListItem } from './atoms/ListItem.tsx';
import { ScrollBox } from './molecules/ScrollBox.tsx';
import { isBranch, rowsOf, treeScroll } from './tree.ts';
import type { TreeNode, TreeRow, TreeState } from './tree.ts';

/** What an open branch shows before its label. */
const OPEN = '-';

/** What a closed branch shows before its label. */
const CLOSED = '+';

/** The cells a node sits in from the node it is under. */
const INDENT = 2;

/** What a leaf shows where a branch has its marker. */
const NO_MARK = padColumns(
	'',
	Math.max(Bun.stringWidth(OPEN), Bun.stringWidth(CLOSED)),
);

/** A node's row: its indent, its marker or a leaf's blank, its label. */
function lineOf({ node, depth }: TreeRow, open: boolean): string {
	const mark = isBranch(node) ? (open ? OPEN : CLOSED) : NO_MARK;
	return `${padColumns('', depth * INDENT)}${mark} ${node.label}`;
}

// Its props are a row's text and whether it is pointed, so a move
// renders the two rows the pointer went between and no other.
const Line = memo(function Line({
	label,
	pointed,
	width,
}: {
	readonly label: string;
	readonly pointed: boolean;
	readonly width?: number;
}): ReactNode {
	return (
		<ListItem
			label={label}
			pointed={pointed}
			{...(width === undefined ? {} : { width })}
		/>
	);
});

/**
 * A tree of nodes as `state` has it: a row for each node not under a
 * closed branch, indented two cells a depth, a branch marked open or
 * closed, the pointed node's row marked. It draws `height` rows of
 * them, the pointed one among them, and cuts each at `width`, or else
 * at the edge.
 */
export function TreeSelect({
	nodes,
	state,
	height = Infinity,
	width,
	empty,
}: {
	readonly nodes: readonly TreeNode[];
	readonly state: TreeState;
	/** The rows it may take, every row by default. */
	readonly height?: number;
	readonly width?: number;
	/** What it says over no nodes; nothing by default. */
	readonly empty?: string;
}): ReactNode {
	const rows = rowsOf(nodes, state.open);
	const scroll = treeScroll(nodes, state, height);
	return (
		<Box
			flexDirection='column'
			{...(width === undefined ? {} : { width, flexShrink: 0 })}
		>
			<ScrollBox
				count={rows.length}
				height={height}
				scroll={scroll}
				rowOf={index => {
					const row = rows[index];
					return row === undefined ? null : (
						<Line
							label={lineOf(row, state.open.has(row.node.id))}
							pointed={index === scroll.at}
							{...(width === undefined ? {} : { width })}
						/>
					);
				}}
				keyOf={index => rows[index]?.node.id ?? index}
				{...(empty === undefined ? {} : { empty })}
			/>
		</Box>
	);
}
