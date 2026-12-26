import { describe, expect, test } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { renderToString } from 'ink';
import type { ReactNode } from 'react';

import { drive, open, shown } from '../../testing/index.ts';
import { useKeyed } from '../hooks/useKeyed.ts';
import { dispatchKeys, helpOf, hintsOf } from '../keys.ts';
import type { KeyPress } from '../keys.ts';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';
import {
	pointedRow,
	rowsOf,
	treeKeys,
	treeScroll,
	treeStateOf,
} from '../tree.ts';
import type { TreeKeys, TreeNode, TreeState } from '../tree.ts';
import { TreeSelect } from '../TreeSelect.tsx';

const RIGHT_KEY = '\u001b[C';

const DOWN_KEY = '\u001b[B';

const ENTER_KEY = '\r';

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
): string | undefined =>
	rowsOf(nodes, state.open)[
		pointedRow(nodes, rowsOf(nodes, state.open), state.pointed)
	]?.node.id;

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
			const state = treeStateOf([], id);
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

	test('a pointer whose node vanished falls to the nearest shown node above it', () => {
		const deep = pressed(CLOSED, [RIGHT, RIGHT, RIGHT, RIGHT]);
		expect(pointedOf(deep)).toBe('src/ui/tree.ts');
		expect(pointedOf({ ...deep, open: new Set(['src']) })).toBe(
			'src/ui',
		);
		expect(pointedOf({ ...deep, open: new Set() })).toBe('src');
		expect(pointedOf(treeStateOf([], 'gone'))).toBe('src');
		expect(pressed({ ...deep, open: new Set() }, [DOWN]).pointed).toBe(
			'docs',
		);
	});

	test("enter answers the pointed node's id, once, and leaves the rest of the burst unread", () => {
		const { heard: calls, pressed: press } = heard();
		const after = press(CLOSED, [
			RIGHT,
			RIGHT,
			RIGHT,
			RIGHT,
			ENTER,
			DOWN,
		]);
		expect(calls.picked).toEqual(['src/ui/tree.ts']);
		expect(pointedOf(after)).toBe('src/ui/tree.ts');
		press(CLOSED, [ENTER]);
		expect(calls.picked).toEqual(['src/ui/tree.ts', 'src']);
		expect(calls.cancelled).toBe(0);
	});

	test('picking leaves only, enter on a branch opens or closes it and answers nothing', () => {
		const { heard: calls, pressed: press } = heard({ pick: 'leaves' });
		const opened = press(CLOSED, [ENTER]);
		expect(idsOf(opened)).toContain('src/ui');
		expect(idsOf(press(opened, [ENTER]))).toEqual(idsOf(CLOSED));
		expect(calls.picked).toEqual([]);
		press(opened, [DOWN, DOWN, ENTER]);
		expect(calls.picked).toEqual(['src/index.ts']);
		press(treeStateOf([], 'empty'), [ENTER]);
		expect(calls.picked).toEqual(['src/index.ts', 'empty']);
	});

	test('esc cancels, and is left to the screen where nothing cancels', () => {
		const { heard: calls, pressed: press } = heard();
		press(CLOSED, [ESC, ENTER]);
		expect(calls).toEqual({ picked: [], cancelled: 1 });
		const alone = treeKeys(NODES, { onPick: () => {} });
		expect(alone(CLOSED).some(each => each.keys.includes('esc'))).toBe(
			false,
		);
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
			['→', 'enters'],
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
		expect(drawnOf(treeStateOf(['src', 'src/ui', 'docs']))).toEqual([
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
					state={treeStateOf(['a'])}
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
