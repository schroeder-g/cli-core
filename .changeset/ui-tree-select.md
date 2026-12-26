---
'@four7/cli-core': minor
---

`/ui` gains a tree select: picking one node from a nested tree whose branches open and close.

A tree is a list of `TreeNode`, each an `id`, a `label` and optional `children`; a node with no children, or an empty list of them, is a leaf. `rowsOf(nodes, open)` answers the rows drawn as `TreeRow`s, each a node with its `depth` and its `parent`'s id: every node, and its children one deeper only where its id is in `open`, so a closed branch is one row. `isBranch(node)` says whether a node has children to show.

Its place is a `TreeState`: the `open` set of ids, the `pointed` id, and `top`, the first row its window shows. `treeStateOf(open, pointed)` answers a first state, closed and on the first row by default. The pointer is an id and not a row, so it stays on its node as rows appear and vanish above it; `pointedRow(nodes, rows, pointed)` answers its row, the nearest shown node above it where its own is under a closed branch, and the first row where it names none.

`treeKeys(nodes, { onPick, onCancel, pick, height })` is its key table, typed by `TreeKeys`. ↑↓, PgUp, PgDn, `g` and `G` move the pointer as `scrollKeys` moves a pointed scroll. → opens a closed branch, and on an open one moves to its first child. ← closes an open branch, and on a leaf or a closed branch moves to its parent. Enter answers the pointed node's id to `onPick` and leaves the rest of the burst unread; with `pick: 'leaves'` enter on a branch opens or closes it instead, and only a leaf is answered. Escape calls `onCancel`, and is not listed without one. A key that can do nothing where the pointer is, → on a leaf or ← on a top node, is not listed, which leaves it to the screen. `height` is the rows the tree is drawn in, so the window follows the pointer only as far as it must.

`TreeSelect({ nodes, state, height, width, empty })` draws the state through `ListItem` rows in a `ScrollBox`: two cells of indent a depth, `+` before a closed branch and `-` before an open one, the pointed row marked with the theme's pointer, each row cut at `width`, and a count on the last row where the rows do not all fit. `treeScroll(nodes, state, height)` answers the `Scroll` it draws at, which is how a screen maps a clicked line to its row.
