import { scrolledTo, scrollKeys, windowOf } from './hooks/useScroll.ts';
import type { Scroll } from './hooks/useScroll.ts';
import { keysOver } from './keys.ts';
import type { Binding, KeyTable } from './keys.ts';

/** One node of a tree: a leaf, or a branch over its children. */
export interface TreeNode {
	/**
	 * What names it among every node of its tree, and what a pick
	 * answers.
	 */
	readonly id: string;
	readonly label: string;
	/** Its children; a node with none, or with an empty list, is a leaf. */
	readonly children?: readonly TreeNode[];
}

/** A node as one row of the tree drawn. */
export interface TreeRow {
	readonly node: TreeNode;
	/** How many nodes it sits under. */
	readonly depth: number;
	/** The id of the node it sits under, none at the top. */
	readonly parent: string | undefined;
}

/** Where a tree select is: what is open and what it points at. */
export interface TreeState {
	/** The ids of the open branches. */
	readonly open: ReadonlySet<string>;
	/**
	 * The id the pointer was last put on. It is not always the node
	 * drawn as pointed: it is `undefined` until a key moves it, it may
	 * name a node now under a closed branch, and it may name a node that
	 * is gone. `pointedNode` answers the node that is pointed.
	 */
	readonly pointed: string | undefined;
	/**
	 * The row the pointer was last on, which holds its place once its
	 * node is gone.
	 */
	readonly at: number;
	/** The first row its window shows. */
	readonly top: number;
	/**
	 * Whether it has answered, by a pick or a cancel. It answers once:
	 * its table then lists no key.
	 */
	readonly answered: boolean;
	/** The id it picked; `undefined` until then, and after a cancel. */
	readonly picked: string | undefined;
}

export interface TreeKeys {
	/**
	 * Enter, with the pointed node's id, once. It is called inside the
	 * key's act, and the state that act answers holds the id as
	 * `picked`. A screen that keeps the pick in the state its keys drive
	 * reads it there: what it sets from here is written over when the
	 * same write held an earlier key.
	 */
	readonly onPick: (id: string) => void;
	/**
	 * Escape, once; the state is then `answered` with nothing `picked`.
	 * Without it the tree lists no Escape, which leaves it to its screen.
	 */
	readonly onCancel?: () => void;
	/**
	 * Which nodes enter picks: any, or leaves alone, enter on a branch
	 * then opening or closing it. Any by default.
	 */
	readonly pick?: 'any' | 'leaves';
	/**
	 * The rows the tree is drawn in, which must be the `height` its
	 * `TreeSelect` is given: PgUp and PgDn move by it, and the window
	 * follows the pointer by it. Every row by default.
	 */
	readonly height?: number;
}

/** A tree's rows and the one pointed: -1 and undefined over no rows. */
interface Placed {
	readonly rows: readonly TreeRow[];
	readonly at: number;
	readonly row: TreeRow | undefined;
}

/** Whether `node` has children to show. */
export const isBranch = (node: TreeNode): boolean =>
	node.children !== undefined && node.children.length > 0;

function walked(
	into: TreeRow[],
	nodes: readonly TreeNode[],
	open: ReadonlySet<string>,
	depth: number,
	parent: string | undefined,
): TreeRow[] {
	for (const node of nodes) {
		into.push({ node, depth, parent });
		if (node.children !== undefined && open.has(node.id))
			walked(into, node.children, open, depth + 1, node.id);
	}
	return into;
}

/**
 * The rows of `nodes` in the order drawn: each node, then its children
 * one deeper where it is in `open`, so a closed node is one row.
 */
export const rowsOf = (
	nodes: readonly TreeNode[],
	open: ReadonlySet<string>,
): TreeRow[] => walked([], nodes, open, 0, undefined);

/**
 * The ids from the top of `nodes` down to `id`, itself last; none where
 * it is not there.
 */
function pathTo(nodes: readonly TreeNode[], id: string): string[] {
	for (const node of nodes) {
		if (node.id === id) return [id];
		const under = pathTo(node.children ?? [], id);
		if (under.length > 0) return [node.id, ...under];
	}
	return [];
}

/**
 * The row of `rows` the pointer of `state` is on: its node's row; for
 * a node under a closed branch, the nearest row above it; and once its
 * node is gone, or before it has one, the row it was last on, held
 * within the rows. -1 over no rows.
 */
function pointedRow(
	nodes: readonly TreeNode[],
	rows: readonly TreeRow[],
	{ pointed, at }: Pick<TreeState, 'pointed' | 'at'>,
): number {
	if (rows.length === 0) return -1;
	const held = Math.max(0, Math.min(Math.floor(at), rows.length - 1));
	if (pointed === undefined) return held;
	const found = rows.findIndex(row => row.node.id === pointed);
	if (found !== -1) return found;
	const shown = pathTo(nodes, pointed)
		.map(id => rows.findIndex(row => row.node.id === id))
		.findLast(row => row !== -1);
	return shown ?? held;
}

/**
 * A tree's first state: the branches `open` names open, pointing at the
 * node `pointed` names, or else at the first row.
 */
export const treeStateOf = ({
	open = [],
	pointed,
}: {
	readonly open?: readonly string[] | ReadonlySet<string>;
	readonly pointed?: string;
} = {}): TreeState => ({
	open: new Set(open),
	pointed,
	at: 0,
	top: 0,
	answered: false,
	picked: undefined,
});

function placed(
	nodes: readonly TreeNode[],
	state: TreeState,
	rows: readonly TreeRow[] = rowsOf(nodes, state.open),
): Placed {
	const at = pointedRow(nodes, rows, state);
	return { rows, at, row: rows[at] };
}

/** The node drawn as pointed, which enter picks; none over no nodes. */
export const pointedNode = (
	nodes: readonly TreeNode[],
	state: TreeState,
): TreeNode | undefined => placed(nodes, state).row?.node;

const scrollOver = (
	{ rows, at }: Placed,
	state: TreeState,
	height: number,
): Scroll => {
	const row = Math.max(0, at);
	const { top } = windowOf(
		{ top: state.top, at: row },
		rows.length,
		height,
	);
	return { top, at: row };
};

/**
 * The scroll a tree in `state` is drawn at in `height` rows: its
 * pointed row, and its window moved from `state.top` only as far as
 * that row takes it. `rows` are `rowsOf(nodes, state.open)`, for a
 * caller that has them already.
 */
export const treeScroll = (
	nodes: readonly TreeNode[],
	state: TreeState,
	height = Infinity,
	rows?: readonly TreeRow[],
): Scroll => scrollOver(placed(nodes, state, rows), state, height);

/** `state` pointing where `scroll` does over `rows`. */
function pointing(
	rows: readonly TreeRow[],
	state: TreeState,
	{ top, at = 0 }: Scroll,
): TreeState {
	const row = rows[at];
	if (row === undefined) return state;
	return row.node.id === state.pointed
		&& at === state.at
		&& top === state.top
		? state
		: { ...state, pointed: row.node.id, at, top };
}

/**
 * `state` with the branch `id` opened or closed and the pointer on it,
 * as a click on its row does. Opening brings its first child into a
 * window `height` rows tall, the branch kept in view. An id on no row
 * only joins or leaves the open set.
 */
export function toggled(
	nodes: readonly TreeNode[],
	state: TreeState,
	id: string,
	height = Infinity,
): TreeState {
	const open = new Set(state.open);
	if (!open.delete(id)) open.add(id);
	const rows = rowsOf(nodes, open);
	const at = rows.findIndex(row => row.node.id === id);
	if (at === -1) return { ...state, open };
	const child = rows[at + 1]?.parent === id ? at + 1 : at;
	const shown = windowOf(
		{ top: state.top, at: child },
		rows.length,
		height,
	);
	const { top } = windowOf({ top: shown.top, at }, rows.length, height);
	return { ...state, open, pointed: id, at, top };
}

/**
 * A tree select's keys over `nodes`: ↑↓, PgUp, PgDn, g and G move the
 * pointer over the rows shown, as `scrollKeys` moves a pointed scroll;
 * → opens a closed branch and on an open one moves to its first child;
 * ← closes an open branch and on any other node moves to its parent;
 * enter answers the pointed node's id; Escape cancels. The pointer is
 * held by id, so it stays on its node as rows come and go above it, and
 * keeps its row once its node is gone. A key that can do nothing where
 * the pointer is, → on a leaf or ← at the top, is not listed, and once
 * it has answered no key is.
 */
export const treeKeys =
	(nodes: readonly TreeNode[], keys: TreeKeys): KeyTable<TreeState> =>
	state => {
		if (state.answered) return [];
		const { onPick, onCancel, pick = 'any', height = Infinity } = keys;
		const here = placed(nodes, state);
		const scroll = scrollOver(here, state, height);
		const { rows, at, row } = here;
		const count = rows.length;

		// A binding acts on the state its table was built for, whose rows
		// are already at hand; any other state is placed afresh.
		const rowsAt = (now: TreeState): readonly TreeRow[] =>
			now === state ? rows : rowsOf(nodes, now.open);

		const scrollAt = (now: TreeState): Scroll =>
			now === state
				? scroll
				: scrollOver(placed(nodes, now), now, height);

		const to = (now: TreeState, target: number): TreeState =>
			pointing(
				rowsAt(now),
				now,
				scrolledTo(scrollAt(now), target, rowsAt(now).length, height),
			);

		const branch = row !== undefined && isBranch(row.node);
		const open = branch && state.open.has(row.node.id);
		const parent =
			row === undefined
				? -1
				: rows.findIndex(each => each.node.id === row.parent);

		const flips = (now: TreeState): TreeState =>
			row === undefined
				? now
				: toggled(nodes, now, row.node.id, height);

		const steps: Binding<TreeState>[] = [];
		if (branch)
			steps.push(
				open
					? {
							keys: ['right'],
							does: 'steps in',
							explains: 'moves to the first child',
							act: now => to(now, at + 1),
						}
					: {
							keys: ['right'],
							does: 'opens',
							explains: 'opens the pointed branch',
							act: flips,
						},
			);
		if (open)
			steps.push({
				keys: ['left'],
				does: 'closes',
				explains: 'closes the pointed branch',
				act: flips,
			});
		else if (parent !== -1)
			steps.push({
				keys: ['left'],
				does: 'steps out',
				explains: 'moves to the parent',
				act: now => to(now, parent),
			});
		if (row !== undefined)
			steps.push(
				pick === 'leaves' && branch
					? {
							keys: ['enter'],
							does: open ? 'closes' : 'opens',
							explains: `${open ? 'closes' : 'opens'} the pointed branch`,
							act: flips,
						}
					: {
							keys: ['enter'],
							does: 'picks',
							explains: 'picks the pointed node',
							keep: true,
							act: now => {
								onPick(row.node.id);
								return { ...now, answered: true, picked: row.node.id };
							},
						},
			);
		if (onCancel !== undefined)
			steps.push({
				keys: ['esc'],
				does: 'cancels',
				keep: true,
				act: now => {
					onCancel();
					return { ...now, answered: true };
				},
			});
		return [
			...keysOver(scrollKeys(count, height), scrollAt, (now, next) =>
				pointing(rowsAt(now), now, next),
			)(state),
			...steps,
		];
	};
