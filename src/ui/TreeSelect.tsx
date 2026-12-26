import { Box } from 'ink';
import { memo, useMemo } from 'react';
import type { ReactNode } from 'react';

import { padColumns } from '../core/text.ts';
import { ListItem } from './atoms/ListItem.tsx';
import { ScrollBox } from './molecules/ScrollBox.tsx';
import { useTheme } from './theme.tsx';
import { isBranch, rowsOf, treeScroll } from './tree.ts';
import type { TreeNode, TreeRow, TreeState } from './tree.ts';

/** What an open branch shows before its label. */
const OPEN = '-';

/** What a closed branch shows before its label. */
const CLOSED = '+';

/** The cells a node sits in from the node it is under. */
const INDENT = 2;

/** The cells of a label that a deep node's indent leaves it at a width. */
const LABEL_KEPT = 6;

/** The cells a marker takes, and the blank after it. */
const MARK_WIDTH =
	Math.max(Bun.stringWidth(OPEN), Bun.stringWidth(CLOSED)) + 1;

/** What a leaf shows where a branch has its marker. */
const NO_MARK = padColumns('', MARK_WIDTH - 1);

// A row whose text and pointed state did not change is not rendered
// again when the pointer moves.
const Item = memo(ListItem);

/**
 * A node's row: its indent, of `most` cells at most, its marker or a
 * leaf's blank, and its label.
 */
function lineOf(
	{ node, depth }: TreeRow,
	open: boolean,
	most: number,
): string {
	const mark = isBranch(node) ? (open ? OPEN : CLOSED) : NO_MARK;
	const indent = padColumns('', Math.min(depth * INDENT, most));
	return `${indent}${mark} ${node.label}`;
}

/**
 * A tree of nodes as `state` has it: a row for each node not under a
 * closed branch, indented two cells a depth, a branch marked open or
 * closed, the pointed node's row marked. It draws `height` rows of
 * them, the pointed one among them, and cuts each at `width`, or else
 * at the edge. Given a `width`, the indent of a deep node stops where
 * it would leave its label under six cells.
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
	/**
	 * The rows it may take, which must be the `height` its `treeKeys`
	 * are given. Left out, it draws every row, however many: each key
	 * then lays out all of them, and a tree taller than the terminal
	 * runs off it, so give one wherever the tree can grow.
	 */
	readonly height?: number;
	readonly width?: number;
	/** What it says over no nodes; nothing by default. */
	readonly empty?: string;
}): ReactNode {
	const { pointer } = useTheme();
	const rows = useMemo(
		() => rowsOf(nodes, state.open),
		[nodes, state.open],
	);
	const scroll = treeScroll(nodes, state, height, rows);
	const most =
		width === undefined
			? Infinity
			: Math.max(
					0,
					width
						- Bun.stringWidth(pointer.glyph)
						- 1
						- MARK_WIDTH
						- LABEL_KEPT,
				);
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
						<Item
							label={lineOf(row, state.open.has(row.node.id), most)}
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
