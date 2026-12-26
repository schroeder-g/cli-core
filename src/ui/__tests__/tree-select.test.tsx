import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { Box, renderToString, Text } from 'ink';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { useKeyed } from '../hooks/useKeyed.ts';
import {
	dispatchKeys,
	helpOf,
	hintsOf,
	hintsWithin,
	keysOver,
	STOP,
} from '../keys.ts';
import type { KeyPress, KeyTable } from '../keys.ts';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';
import {
	pointedNode,
	rowsOf,
	toggled,
	treeKeys,
	treeScroll,
	treeStateOf,
} from '../tree.ts';
import type { TreeKeys, TreeNode, TreeState } from '../tree.ts';
import { TreeSelect } from '../TreeSelect.tsx';

const RIGHT_KEY = '\u001b[C';

const DOWN_KEY = '\u001b[B';

const ENTER_KEY = '\r';

/** G then enter, as one write hands a screen both. */
const LAST_THEN_ENTER = 'G\r';

const UP: KeyPress = { key: 'up' };

const DOWN: KeyPress = { key: 'down' };

const LEFT: KeyPress = { key: 'left' };

const RIGHT: KeyPress = { key: 'right' };

const ENTER: KeyPress = { key: 'enter' };

const ESC: KeyPress = { key: 'esc' };

const LAST: KeyPress = { text: 'G' };

const NODES: readonly TreeNode[] = [
	{
		id: 'src',
		label: 'src',
		children: [
			{
				id: 'src/ui',
				label: 'ui',
				children: [
					{ id: 'src/ui/tree.ts', label: 'tree.ts' },
					{ id: 'src/ui/keys.ts', label: 'keys.ts' },
				],
			},
			{ id: 'src/index.ts', label: 'index.ts' },
		],
	},
	{
		id: 'docs',
		label: 'docs',
		children: [{ id: 'docs/README.md', label: 'README.md' }],
	},
	{ id: 'LICENSE', label: 'LICENSE' },
	{ id: 'empty', label: 'empty', children: [] },
];

/** A flat tree taller than the window the scrolling tests draw. */
const TALL: readonly TreeNode[] = Array.from(
	{ length: 12 },
	(_, at) => ({
		id: `n${at}`,
		label: `node ${at}`,
	}),
);

const HEIGHT = 5;

/** Eight closed branches of two leaves each. */
const BRANCHES: readonly TreeNode[] = Array.from(
	{ length: 8 },
	(_, at) => ({
		id: `b${at}`,
		label: `branch ${at}`,
		children: [
			{ id: `b${at}/x`, label: 'x' },
			{ id: `b${at}/y`, label: 'y' },
		],
	}),
);

const CLOSED = treeStateOf();

/** What a table's callbacks were handed, in order. */
interface Heard {
	readonly picked: string[];
	cancelled: number;
}

const idsOf = (state: TreeState, nodes = NODES): string[] =>
	rowsOf(nodes, state.open).map(row => row.node.id);

const pointedOf = (
	state: TreeState,
	nodes = NODES,
): string | undefined => pointedNode(nodes, state)?.id;

function heard(
	options: Partial<TreeKeys> = {},
	nodes = NODES,
): {
	readonly heard: Heard;
	readonly pressed: (
		state: TreeState,
		presses: readonly KeyPress[],
	) => TreeState;
	readonly table: ReturnType<typeof treeKeys>;
} {
	const calls: Heard = { picked: [], cancelled: 0 };
	const table = treeKeys(nodes, {
		onPick: id => {
			calls.picked.push(id);
		},
		onCancel: () => {
			calls.cancelled += 1;
		},
		...options,
	});
	return {
		heard: calls,
		table,
		pressed: (state, presses) =>
			dispatchKeys(table, state, presses).state,
	};
}

const pressed = (
	state: TreeState,
	presses: readonly KeyPress[],
): TreeState => heard().pressed(state, presses);

const linesOf = (drawn: ReactNode, columns = 40): string[] =>
	stripVTControlCharacters(renderToString(drawn, { columns })).split(
		'\n',
	);

const drawnOf = (
	state: TreeState,
	nodes = NODES,
	height?: number,
): string[] =>
	linesOf(
		<TreeSelect
			nodes={nodes}
			state={state}
			{...(height === undefined ? {} : { height })}
		/>,
	);

/** A tree alone on a screen, its keys driving it. */
function Picking({
	onPick,
}: {
	readonly onPick: (id: string) => void;
}): ReactNode {
	const [state] = useKeyed(CLOSED, treeKeys(NODES, { onPick }));
	return (
		<TreeSelect
			nodes={NODES}
			state={state}
		/>
	);
}

/** A screen that holds a tree beside a word of its own. */
interface Lifted {
	readonly tree: TreeState;
	readonly said: string;
}

/** A tree lifted into a screen's state, which reads the pick from it. */
function Lifting({
	onEnd,
}: {
	readonly onEnd: (said: string) => void;
}): ReactNode {
	const table: KeyTable<Lifted> = now => [
		...keysOver(
			treeKeys(NODES, { onPick: () => {} }),
			(lifted: Lifted) => lifted.tree,
			(lifted, tree) => ({ ...lifted, tree }),
		)(now),
		{
			keys: ['q'],
			does: 'quits',
			act: lifted => {
				onEnd(lifted.tree.picked ?? 'nothing');
				return STOP;
			},
		},
	];

	const [state] = useKeyed<Lifted>({ tree: CLOSED, said: '' }, table);
	return (
		<Box flexDirection='column'>
			<TreeSelect
				nodes={NODES}
				state={state.tree}
			/>
			<Text>{`picked ${state.tree.picked ?? 'nothing'}`}</Text>
		</Box>
	);
}

describe('rowsOf', () => {
	test('a closed node contributes one row', () => {
		expect(rowsOf(NODES, new Set())).toEqual([
			{ node: NODES[0]!, depth: 0, parent: undefined },
			{ node: NODES[1]!, depth: 0, parent: undefined },
			{ node: NODES[2]!, depth: 0, parent: undefined },
			{ node: NODES[3]!, depth: 0, parent: undefined },
		]);
	});

	test('opening a node adds its children at depth + 1', () => {
		expect(
			rowsOf(NODES, new Set(['src'])).map(({ node, depth, parent }) => [
				node.id,
				depth,
				parent,
			]),
		).toEqual([
			['src', 0, undefined],
			['src/ui', 1, 'src'],
			['src/index.ts', 1, 'src'],
			['docs', 0, undefined],
			['LICENSE', 0, undefined],
			['empty', 0, undefined],
		]);
		expect(
			rowsOf(NODES, new Set(['src', 'src/ui'])).map(
				({ node, depth, parent }) => [node.id, depth, parent],
			),
		).toEqual([
			['src', 0, undefined],
			['src/ui', 1, 'src'],
			['src/ui/tree.ts', 2, 'src/ui'],
			['src/ui/keys.ts', 2, 'src/ui'],
			['src/index.ts', 1, 'src'],
			['docs', 0, undefined],
			['LICENSE', 0, undefined],
			['empty', 0, undefined],
		]);
	});

	test('a node open under a closed one takes no rows', () => {
		expect(
			rowsOf(NODES, new Set(['src/ui'])).map(row => row.node.id),
		).toEqual(['src', 'docs', 'LICENSE', 'empty']);
	});
});

describe('a tree select opens and closes its nodes', () => {
	test('→ on a closed branch opens it, and only then do its children take rows', () => {
		expect(idsOf(CLOSED)).toEqual(['src', 'docs', 'LICENSE', 'empty']);
		const opened = pressed(CLOSED, [RIGHT]);
		expect(idsOf(opened)).toEqual([
			'src',
			'src/ui',
			'src/index.ts',
			'docs',
			'LICENSE',
			'empty',
		]);
		expect(pointedOf(opened)).toBe('src');
	});

	test('→ on an open branch moves to its first child', () => {
		const inside = pressed(CLOSED, [RIGHT, RIGHT]);
		expect(pointedOf(inside)).toBe('src/ui');
		expect(idsOf(inside)).toEqual(idsOf(pressed(CLOSED, [RIGHT])));
	});

	test('← on an open branch closes it', () => {
		const opened = pressed(CLOSED, [RIGHT]);
		const closed = pressed(opened, [LEFT]);
		expect(idsOf(closed)).toEqual(['src', 'docs', 'LICENSE', 'empty']);
		expect(pointedOf(closed)).toBe('src');
	});

	test('← on a leaf moves to its parent', () => {
		const leaf = pressed(CLOSED, [RIGHT, RIGHT, RIGHT, RIGHT, DOWN]);
		expect(pointedOf(leaf)).toBe('src/ui/keys.ts');
		const parent = pressed(leaf, [LEFT]);
		expect(pointedOf(parent)).toBe('src/ui');
		expect(idsOf(parent)).toEqual(idsOf(leaf));
	});

	test('← on a closed branch moves to its parent, and at the top is left to the screen', () => {
		const branch = pressed(CLOSED, [RIGHT, RIGHT]);
		expect(pointedOf(pressed(branch, [LEFT]))).toBe('src');
		const { table } = heard();
		expect(table(CLOSED).some(each => each.keys.includes('left'))).toBe(
			false,
		);
		expect(pressed(CLOSED, [LEFT])).toBe(CLOSED);
	});

	test('→ on a leaf, or on a branch with no children, is left to the screen', () => {
		const { table, pressed: press } = heard();
		for (const id of ['LICENSE', 'empty']) {
			const state = treeStateOf({ pointed: id });
			expect(
				table(state).some(each => each.keys.includes('right')),
			).toBe(false);
			expect(press(state, [RIGHT])).toBe(state);
		}
	});

	test('closing a branch above the pointer keeps the pointer on its node', () => {
		const below = pressed(CLOSED, [RIGHT, DOWN, DOWN, DOWN]);
		expect(pointedOf(below)).toBe('docs');
		expect(drawnOf(below)).toEqual([
			'  - src',
			'    + ui',
			'      index.ts',
			'▸ + docs',
			'    LICENSE',
			'    empty',
		]);
		// A click on a row above, as a screen's mouse would close it.
		const closed: TreeState = { ...below, open: new Set() };
		expect(pointedOf(closed)).toBe('docs');
		expect(drawnOf(closed)).toEqual([
			'  + src',
			'▸ + docs',
			'    LICENSE',
			'    empty',
		]);
		const reopened: TreeState = {
			...closed,
			open: new Set(['src', 'src/ui']),
		};
		expect(pointedOf(reopened)).toBe('docs');
		expect(pointedOf(pressed(reopened, [UP]))).toBe('src/index.ts');
	});

	test('a pointer whose node is under a closed branch falls to the nearest shown node above it', () => {
		const deep = pressed(CLOSED, [RIGHT, RIGHT, RIGHT, RIGHT]);
		expect(pointedOf(deep)).toBe('src/ui/tree.ts');
		expect(deep.pointed).toBe('src/ui/tree.ts');
		expect(pointedOf({ ...deep, open: new Set(['src']) })).toBe(
			'src/ui',
		);
		expect(pointedOf({ ...deep, open: new Set() })).toBe('src');
		expect(pointedOf(treeStateOf({ pointed: 'gone' }))).toBe('src');
		expect(CLOSED.pointed).toBeUndefined();
		expect(pointedOf(CLOSED)).toBe('src');
		expect(pointedOf(CLOSED, [])).toBeUndefined();
		expect(pressed({ ...deep, open: new Set() }, [DOWN]).pointed).toBe(
			'docs',
		);
	});

	test('a pointer whose node is removed keeps its row, and enter picks what is there', () => {
		const { heard: calls, pressed: press } = heard(
			{ height: HEIGHT },
			TALL,
		);
		const far = press(
			CLOSED,
			Array.from({ length: 9 }, () => DOWN),
		);
		expect(far).toMatchObject({ pointed: 'n9', at: 9, top: 6 });
		const without = TALL.filter(node => node.id !== 'n9');
		expect(pointedOf(far, without)).toBe('n10');
		expect(treeScroll(without, far, HEIGHT)).toEqual({ top: 6, at: 9 });
		expect(drawnOf(far, without, HEIGHT)).toEqual([
			'    node 6',
			'    node 7',
			'    node 8',
			'▸   node 10',
			'  7 to 10 of 11',
		]);
		dispatchKeys(
			treeKeys(without, {
				onPick: id => {
					calls.picked.push(id);
				},
				height: HEIGHT,
			}),
			far,
			[ENTER],
		);
		expect(calls.picked).toEqual(['n10']);
		expect(pointedOf(far, TALL.slice(0, 4))).toBe('n3');

		const nested = pressed(CLOSED, [RIGHT, RIGHT, RIGHT, RIGHT, DOWN]);
		expect(nested).toMatchObject({ pointed: 'src/ui/keys.ts', at: 3 });
		const pruned: readonly TreeNode[] = [
			{
				id: 'src',
				label: 'src',
				children: [
					{
						id: 'src/ui',
						label: 'ui',
						children: [{ id: 'src/ui/tree.ts', label: 'tree.ts' }],
					},
					{ id: 'src/index.ts', label: 'index.ts' },
				],
			},
			...NODES.slice(1),
		];
		expect(pointedOf(nested, pruned)).toBe('src/index.ts');
	});

	test("enter answers the pointed node's id once, and the state holds it", () => {
		const { heard: calls, pressed: press, table } = heard();
		const after = press(CLOSED, [
			RIGHT,
			RIGHT,
			RIGHT,
			RIGHT,
			ENTER,
			DOWN,
			ENTER,
		]);
		expect(calls.picked).toEqual(['src/ui/tree.ts']);
		expect(after).toMatchObject({
			answered: true,
			picked: 'src/ui/tree.ts',
			pointed: 'src/ui/tree.ts',
		});
		expect(table(after)).toEqual([]);
		expect(press(after, [ENTER, ESC, DOWN])).toBe(after);
		expect(calls).toEqual({ picked: ['src/ui/tree.ts'], cancelled: 0 });
		expect(CLOSED).toMatchObject({
			answered: false,
			picked: undefined,
		});
	});

	test('picking leaves only, enter on a branch opens or closes it and answers nothing', () => {
		const {
			heard: calls,
			pressed: press,
			table,
		} = heard({ pick: 'leaves' });
		const opened = press(CLOSED, [ENTER]);
		expect(idsOf(opened)).toContain('src/ui');
		expect(opened.answered).toBe(false);
		expect(idsOf(press(opened, [ENTER]))).toEqual(idsOf(CLOSED));
		expect(calls.picked).toEqual([]);
		expect(hintsOf(table(CLOSED))).toContainEqual(['enter', 'opens']);
		expect(hintsOf(table(opened))).toContainEqual(['enter', 'closes']);
		press(opened, [DOWN, DOWN, ENTER]);
		expect(calls.picked).toEqual(['src/index.ts']);
		press(treeStateOf({ pointed: 'empty' }), [ENTER]);
		expect(calls.picked).toEqual(['src/index.ts', 'empty']);
	});

	test('esc cancels once, and is left to the screen where nothing cancels', () => {
		const { heard: calls, pressed: press } = heard();
		const after = press(CLOSED, [ESC, ENTER, ESC]);
		expect(calls).toEqual({ picked: [], cancelled: 1 });
		expect(after).toMatchObject({ answered: true, picked: undefined });
		const alone = treeKeys(NODES, { onPick: () => {} });
		expect(alone(CLOSED).some(each => each.keys.includes('esc'))).toBe(
			false,
		);
	});

	test('a move and enter in one write leave the pick in the state a screen lifts the tree into', async () => {
		const { result } = await drive(
			open(
				(stdin, stdout) =>
					presentView({
						io: { stdin, stdout, stderr: stdout },
						refusal: 'needs a terminal',
						view: () => Promise.resolve(Lifting),
						props: (exit: Exit<string>) => ({
							onEnd: (said: string) => exit.done(said),
						}),
					}),
				{ columns: 40, rows: 24 },
			),
			[shown('+ src', LAST_THEN_ENTER), shown('picked empty', 'q')],
		);
		expect(result).toBe('empty');
	});

	test('↑↓ move over the rows shown and stop at either end', () => {
		expect(pointedOf(pressed(CLOSED, [DOWN]))).toBe('docs');
		expect(pressed(CLOSED, [UP])).toBe(CLOSED);
		const last = pressed(CLOSED, [LAST]);
		expect(pointedOf(last)).toBe('empty');
		expect(pressed(last, [DOWN])).toBe(last);
	});

	test('names its keys on the hint line and in the ? list', () => {
		const { table } = heard();
		expect(hintsOf(table(CLOSED))).toEqual([
			['↑↓', 'moves'],
			['→', 'opens'],
			['enter', 'picks'],
			['esc', 'cancels'],
		]);
		const inside = pressed(CLOSED, [RIGHT, RIGHT]);
		expect(hintsOf(table(pressed(CLOSED, [RIGHT])))).toEqual([
			['↑↓', 'moves'],
			['→', 'steps in'],
			['←', 'closes'],
			['enter', 'picks'],
			['esc', 'cancels'],
		]);
		expect(helpOf(table(inside))).toEqual([
			['↑↓', 'moves a row'],
			['PgUp PgDn', 'moves a page'],
			['g G', 'jumps to the first or the last row'],
			['→', 'opens the pointed branch'],
			['←', 'moves to the parent'],
			['enter', 'picks the pointed node'],
			['esc', 'cancels'],
		]);
		expect(
			helpOf(heard({ pick: 'leaves' }).table(CLOSED)),
		).toContainEqual(['enter', 'opens the pointed branch']);
		expect(hintsOf(table(inside))).toContainEqual(['←', 'steps out']);
	});

	test('keeps enter and esc on a hint line too narrow for the rest', () => {
		const { table } = heard();
		const narrow = hintsWithin(table(pressed(CLOSED, [RIGHT])), 30);
		expect(narrow).toContainEqual(['enter', 'picks']);
		expect(narrow).toContainEqual(['esc', 'cancels']);
		expect(narrow).not.toContainEqual(['↑↓', 'moves']);
	});

	test('over no nodes it lists esc alone and draws what it is told to', () => {
		const { table } = heard({}, []);
		expect(hintsOf(table(CLOSED))).toEqual([['esc', 'cancels']]);
		expect(
			linesOf(
				<TreeSelect
					nodes={[]}
					state={CLOSED}
					empty='nothing here'
				/>,
			),
		).toEqual(['  nothing here']);
	});

	test('indents two cells a depth and marks each branch open or closed', () => {
		expect(
			drawnOf(treeStateOf({ open: ['src', 'src/ui', 'docs'] })),
		).toEqual([
			'▸ - src',
			'    - ui',
			'        tree.ts',
			'        keys.ts',
			'      index.ts',
			'  - docs',
			'      README.md',
			'    LICENSE',
			'    empty',
		]);
	});

	test('cuts every row at its width', () => {
		const wide: readonly TreeNode[] = [
			{
				id: 'a',
				label: 'a branch whose label is long',
				children: [
					{ id: 'a/b', label: 'a leaf whose label is 長い長い長い' },
				],
			},
			...TALL,
		];
		for (const width of [6, 11, 16]) {
			const lines = linesOf(
				<TreeSelect
					nodes={wide}
					state={treeStateOf({ open: ['a'] })}
					height={HEIGHT}
					width={width}
				/>,
			);
			expect(lines).toHaveLength(HEIGHT);
			for (const line of lines)
				expect(Bun.stringWidth(line)).toBeLessThanOrEqual(width);
			expect(lines[0]).toEndWith('…');
		}
	});

	test('keeps the pointed row in a window of its height, moved only as far as it must', () => {
		const { pressed: press } = heard({ height: HEIGHT }, TALL);
		expect(drawnOf(CLOSED, TALL, HEIGHT)).toEqual([
			'▸   node 0',
			'    node 1',
			'    node 2',
			'    node 3',
			'  1 to 4 of 12',
		]);
		const down = press(CLOSED, [DOWN, DOWN, DOWN, DOWN]);
		expect(down).toMatchObject({ pointed: 'n4', top: 1 });
		expect(drawnOf(down, TALL, HEIGHT)).toEqual([
			'    node 1',
			'    node 2',
			'    node 3',
			'▸   node 4',
			'  2 to 5 of 12',
		]);
		const up = press(down, [UP]);
		expect(up).toMatchObject({ pointed: 'n3', top: 1 });
		const last = press(CLOSED, [LAST]);
		expect(last).toMatchObject({ pointed: 'n11', top: 8 });
		expect(drawnOf(last, TALL, HEIGHT).at(-1)).toBe('  9 to 12 of 12');
	});

	test('draws the pointed row in view whatever top its state holds', () => {
		const stale: TreeState = { ...CLOSED, pointed: 'n9', top: 0 };
		expect(treeScroll(TALL, stale, HEIGHT)).toEqual({ top: 6, at: 9 });
		expect(drawnOf(stale, TALL, HEIGHT)).toContain('▸   node 9');
	});

	test('opening a branch on the last row of its window brings its first child in', () => {
		const { pressed: press } = heard({ height: HEIGHT }, BRANCHES);
		const low = press(CLOSED, [DOWN, DOWN, DOWN]);
		expect(drawnOf(low, BRANCHES, HEIGHT)).toEqual([
			'  + branch 0',
			'  + branch 1',
			'  + branch 2',
			'▸ + branch 3',
			'  1 to 4 of 8',
		]);
		const opened = press(low, [RIGHT]);
		expect(opened).toMatchObject({ pointed: 'b3', at: 3, top: 1 });
		expect(drawnOf(opened, BRANCHES, HEIGHT)).toEqual([
			'  + branch 1',
			'  + branch 2',
			'▸ - branch 3',
			'      x',
			'  2 to 5 of 10',
		]);
		const closed = press(opened, [LEFT]);
		expect(closed).toMatchObject({ pointed: 'b3', at: 3, top: 1 });
		expect(drawnOf(closed, BRANCHES, HEIGHT)).toEqual([
			'  + branch 1',
			'  + branch 2',
			'▸ + branch 3',
			'  + branch 4',
			'  2 to 5 of 8',
		]);
	});

	test('opening and closing a branch in a scrolled window moves it no further than it must', () => {
		const { pressed: press } = heard({ height: HEIGHT }, BRANCHES);
		const scrolled = press(CLOSED, [
			DOWN,
			DOWN,
			DOWN,
			DOWN,
			DOWN,
			UP,
			UP,
		]);
		expect(scrolled).toMatchObject({ pointed: 'b3', top: 2 });
		const opened = press(scrolled, [RIGHT]);
		expect(opened).toMatchObject({ pointed: 'b3', top: 2 });
		expect(drawnOf(opened, BRANCHES, HEIGHT)).toEqual([
			'  + branch 2',
			'▸ - branch 3',
			'      x',
			'      y',
			'  3 to 6 of 10',
		]);
		const inside = press(opened, [RIGHT, DOWN]);
		expect(inside).toMatchObject({ pointed: 'b3/y', top: 2 });
		const out = press(inside, [LEFT, LEFT]);
		expect(out).toMatchObject({ pointed: 'b3', top: 2 });
		expect(idsOf(out, BRANCHES)).toHaveLength(8);
		const above: TreeState = {
			...press(opened, [DOWN, DOWN, DOWN, DOWN]),
			open: new Set(),
		};
		expect(pointedOf(above, BRANCHES)).toBe('b5');
		expect(drawnOf(above, BRANCHES, HEIGHT)).toContain('▸ + branch 5');
	});

	test('toggled opens or closes a branch by id and points at it, as a click does', () => {
		const opened = toggled(NODES, CLOSED, 'docs');
		expect(idsOf(opened)).toContain('docs/README.md');
		expect(opened).toMatchObject({ pointed: 'docs', at: 1 });
		expect(idsOf(toggled(NODES, opened, 'docs'))).toEqual(
			idsOf(CLOSED),
		);
		const hidden = toggled(NODES, CLOSED, 'src/ui');
		expect(hidden.open.has('src/ui')).toBe(true);
		expect(hidden.pointed).toBeUndefined();
		expect(
			toggled(BRANCHES, treeStateOf({ pointed: 'b3' }), 'b3', HEIGHT),
		).toMatchObject({ top: 1, at: 3 });
	});

	test('opens only what an array or a set of ids names', () => {
		expect(idsOf(treeStateOf({ open: new Set(['docs']) }))).toContain(
			'docs/README.md',
		);
		// @ts-expect-error a bare id is not a list of them
		treeStateOf({ open: 'src' });
		// @ts-expect-error nor is one in the state's place
		treeStateOf('src');
	});

	test('draws a label with nothing in it that drives the terminal', () => {
		const odd: readonly TreeNode[] = [
			{ id: 'a', label: 'one\ntwo' },
			{ id: 'b', label: 'red\u001b[31m' },
			{ id: 'c', label: 'over\u202eride' },
		];
		expect(drawnOf(CLOSED, odd)).toEqual([
			'▸   one\\x0atwo',
			'    red\\x1b[31m',
			'    over\\u{202e}ride',
		]);
	});

	test('at a width, a deep node keeps cells for its label', () => {
		const chain = (depth: number): TreeNode =>
			depth === 12
				? { id: 'leaf', label: 'needle.ts' }
				: {
						id: `d${depth}`,
						label: `dir${depth}`,
						children: [chain(depth + 1)],
					};

		const open = Array.from({ length: 12 }, (_, depth) => `d${depth}`);
		const lines = linesOf(
			<TreeSelect
				nodes={[chain(0)]}
				state={treeStateOf({ open, pointed: 'leaf' })}
				width={24}
			/>,
		);
		expect(lines[1]).toBe('    - dir1');
		expect(lines.at(-1)).toBe('▸                 needl…');
		for (const line of lines)
			expect(Bun.stringWidth(line)).toBeLessThanOrEqual(24);
	});

	test('answers the id a terminal picks with →, ↓ and enter', async () => {
		const { result, screen } = await drive(
			open(
				(stdin, stdout) =>
					presentView({
						io: { stdin, stdout, stderr: stdout },
						refusal: 'needs a terminal',
						view: () => Promise.resolve(Picking),
						props: (exit: Exit<string>) => ({
							onPick: (id: string) => exit.done(id),
						}),
					}),
				{ columns: 40, rows: 24 },
			),
			[
				shown('+ src', RIGHT_KEY),
				shown('- src', DOWN_KEY),
				shown('▸   + ui', ENTER_KEY),
			],
		);
		expect(result).toBe('src/ui');
		expect(screen).toContain('index.ts');
	});
});
