import { scrolledTo, scrollKeys } from './hooks/useScroll.ts';
import type { Scroll } from './hooks/useScroll.ts';
import { keysOver, STOP } from './keys.ts';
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
	/** The id of the pointed node; the first row where it names none. */
	readonly pointed: string | undefined;
	/** The first row its window shows. */
	readonly top: number;
}

export interface TreeKeys {
	/** Enter, with the pointed node's id. */
	readonly onPick: (id: string) => void;
	/**
	 * Escape. Without it the tree lists no Escape, which leaves it to its
	 * screen.
	 */
	readonly onCancel?: () => void;
	/**
	 * Which nodes enter picks: any, or leaves alone, enter on a branch
	 * then opening or closing it. Any by default.
	 */
	readonly pick?: 'any' | 'leaves';
	/** The rows the tree is drawn in, every row by default. */
	readonly height?: number;
}

/** A tree's rows and the one pointed, undefined over no rows. */
interface Placed {
	readonly rows: readonly TreeRow[];
	readonly at: number;
	readonly row: TreeRow | undefined;
}

/** Whether `node` has children to show. */
export const isBranch = (node: TreeNode): boolean =>
	node.children !== undefined && node.children.length > 0;

/**
 * The rows of `nodes` in the order drawn: each node, then its children
 * one deeper where it is in `open`, so a closed node is one row.
 */
export function rowsOf(
	nodes: readonly TreeNode[],
	open: ReadonlySet<string>,
	depth = 0,
	parent?: string,
): TreeRow[] {
	return nodes.flatMap(node => [
		{ node, depth, parent },
		...(open.has(node.id)
			? rowsOf(node.children ?? [], open, depth + 1, node.id)
			: []),
	]);
}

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
 * The row of `rows` the node `pointed` is on. A node under a closed
 * branch takes the nearest row above it, and an id that names no node,
 * or none, the first row; -1 over no rows.
 */
export function pointedRow(
	nodes: readonly TreeNode[],
	rows: readonly TreeRow[],
	pointed: string | undefined,
): number {
	if (rows.length === 0) return -1;
	if (pointed === undefined) return 0;
	const found = rows.findIndex(row => row.node.id === pointed);
	if (found !== -1) return found;
	const shown = pathTo(nodes, pointed)
		.map(id => rows.findIndex(row => row.node.id === id))
		.findLast(at => at !== -1);
	return shown ?? 0;
}

/**
 * A tree's first state: `open` open, pointing at `pointed` or the first
 * row.
 */
export const treeStateOf = (
	open: Iterable<string> = [],
	pointed?: string,
): TreeState => ({ open: new Set(open), pointed, top: 0 });

function placed(nodes: readonly TreeNode[], state: TreeState): Placed {
	const rows = rowsOf(nodes, state.open);
	const at = pointedRow(nodes, rows, state.pointed);
	return { rows, at, row: rows[at] };
}

/**
 * The scroll a tree in `state` is drawn at in `height` rows: its
 * pointed row, and its window moved from `state.top` only as far as
 * that row takes it.
 */
export function treeScroll(
	nodes: readonly TreeNode[],
	state: TreeState,
	height = Infinity,
): Scroll {
	const { rows, at } = placed(nodes, state);
	const row = Math.max(0, at);
	return scrolledTo(
		{ top: state.top, at: row },
		row,
		rows.length,
		height,
	);
}

/** `state` pointing at row `at` of its rows, the window following. */
function pointing(
	nodes: readonly TreeNode[],
	state: TreeState,
	at: number,
	height: number,
): TreeState {
	const { rows } = placed(nodes, state);
	const row = rows[at];
	if (row === undefined) return state;
	const { top } = scrolledTo(
		treeScroll(nodes, state, height),
		at,
		rows.length,
		height,
	);
	return row.node.id === state.pointed && top === state.top
		? state
		: { ...state, pointed: row.node.id, top };
}

/** `state` with the branch `id` open or closed, pointing at it. */
const toggled = (state: TreeState, id: string): TreeState => ({
	...state,
	pointed: id,
	open: new Set(
		state.open.has(id)
			? [...state.open].filter(each => each !== id)
			: [...state.open, id],
	),
});

/** → on `row`: opens a closed branch, steps into an open one. */
function stepsIn(
	nodes: readonly TreeNode[],
	{ at, row }: Placed,
	open: boolean,
	height: number,
): Binding<TreeState>[] {
	if (row === undefined || !isBranch(row.node)) return [];
	return [
		open
			? {
					keys: ['right'],
					does: 'enters',
					explains: 'moves to the first child',
					act: now => pointing(nodes, now, at + 1, height),
				}
			: {
					keys: ['right'],
					does: 'opens',
					explains: 'opens the pointed branch',
					act: now => toggled(now, row.node.id),
				},
	];
}

/** ← on `row`: closes an open branch, else moves to the parent. */
function stepsOut(
	nodes: readonly TreeNode[],
	{ rows, row }: Placed,
	open: boolean,
	height: number,
): Binding<TreeState>[] {
	if (row === undefined) return [];
	if (open)
		return [
			{
				keys: ['left'],
				does: 'closes',
				explains: 'closes the pointed branch',
				act: now => toggled(now, row.node.id),
			},
		];
	const parent = rows.findIndex(each => each.node.id === row.parent);
	return parent === -1
		? []
		: [
				{
					keys: ['left'],
					does: 'parent',
					explains: 'moves to the parent',
					act: now => pointing(nodes, now, parent, height),
				},
			];
}

/** Enter on `row`: picks it, or under `leaves` opens or closes a branch. */
function picks(
	{ row }: Placed,
	open: boolean,
	{ onPick, pick = 'any' }: TreeKeys,
): Binding<TreeState>[] {
	if (row === undefined) return [];
	if (pick === 'leaves' && isBranch(row.node))
		return [
			{
				keys: ['enter'],
				does: open ? 'closes' : 'opens',
				explains: `${open ? 'closes' : 'opens'} the pointed branch`,
				shown: 'help',
				act: now => toggled(now, row.node.id),
			},
		];
	return [
		{
			keys: ['enter'],
			does: 'picks',
			explains: 'picks the pointed node',
			keep: true,
			act: () => {
				onPick(row.node.id);
				return STOP;
			},
		},
	];
}

/**
 * A tree select's keys over `nodes`: ↑↓, PgUp, PgDn, g and G move the
 * pointer over the rows shown, as `scrollKeys` moves a pointed scroll;
 * → opens a closed branch and on an open one moves to its first child;
 * ← closes an open branch and on any other node moves to its parent;
 * enter answers the pointed node's id and leaves the rest of the burst
 * unread; Escape cancels. The pointer is held by id, so it stays on its
 * node as rows come and go above it. A key that can do nothing where
 * the pointer is, → on a leaf or ← at the top, is not listed.
 */
export const treeKeys =
	(nodes: readonly TreeNode[], keys: TreeKeys): KeyTable<TreeState> =>
	state => {
		const { onCancel, height = Infinity } = keys;
		const here = placed(nodes, state);
		const open =
			here.row !== undefined
			&& isBranch(here.row.node)
			&& state.open.has(here.row.node.id);
		return [
			...keysOver(
				scrollKeys(here.rows.length, height),
				(now: TreeState) => treeScroll(nodes, now, height),
				(now, scroll) => pointing(nodes, now, scroll.at ?? 0, height),
			)(state),
			...stepsIn(nodes, here, open, height),
			...stepsOut(nodes, here, open, height),
			...picks(here, open, keys),
			...(onCancel === undefined
				? []
				: [
						{
							keys: ['esc'],
							does: 'cancels',
							act: () => {
								onCancel();
								return STOP;
							},
						} satisfies Binding<TreeState>,
					]),
		];
	};
