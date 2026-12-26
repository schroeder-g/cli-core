import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { renderToString, Text } from 'ink';
import { useEffect } from 'react';
import type { ComponentType, ReactNode } from 'react';

import { widthOf } from '../../core/text.ts';
import { drawn, drive, open, shown } from '../../testing/index.ts';
import type { Step } from '../../testing/index.ts';
import { useKeyed } from '../hooks/useKeyed.ts';
import { tabsKeys } from '../hooks/useTabs.ts';
import { hintsOf, hintsWithin, STOP } from '../keys.ts';
import type { KeyTable } from '../keys.ts';
import { Dialog, dialogKeys } from '../molecules/Dialog.tsx';
import { Tabs } from '../molecules/Tabs.tsx';
import type { Tab } from '../molecules/Tabs.tsx';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';

const ENTER = '\r';

const ESCAPE = '\u001b';

const TAB = '\t';

const LEFT = '\u001b[D';

const RIGHT = '\u001b[C';

/** Holds three of the six labels, with a `…` either side. */
const THREE = 25;

const NAMES = [1, 2, 3, 4, 5, 6];

const linesOf = (node: ReactNode, columns = 80): string[] =>
	stripVTControlCharacters(renderToString(node, { columns })).split(
		'\n',
	);

const widest = (lines: readonly string[]): number =>
	widthOf(lines, line => line);

const tabs: readonly Tab[] = NAMES.map(n => ({
	id: `id-${n}`,
	label: `tab-${n}`,
	body: <Text>{`body ${n}`}</Text>,
}));

/** The label row of `list` with the tab at `at` selected. */
const labelsAt = (
	at: number,
	width = THREE,
	list: readonly Tab[] = tabs,
): string =>
	linesOf(
		<Tabs
			tabs={list}
			at={at}
			width={width}
		/>,
	)[0] ?? '';

interface AskProps {
	readonly onRan: (what: string) => void;
}

/** A dialog on a screen of its own, hinting the keys of its table. */
function Ask({ onRan }: AskProps): ReactNode {
	const ran = (what: string) => (): typeof STOP => {
		onRan(what);
		return STOP;
	};

	const table: KeyTable<number> = dialogKeys<number>({
		onConfirm: ran('confirm'),
		onCancel: ran('cancel'),
		confirms: 'deletes it',
		cancels: 'keeps it',
	});
	const [state] = useKeyed(0, table);
	return (
		<Dialog
			title='Delete api?'
			hints={hintsOf(table(state))}
		>
			<Text>Its logs go too.</Text>
		</Dialog>
	);
}

/** Presents `view` on a fake terminal and sends it `steps`. */
const driven = <P extends object, T>(
	view: ComponentType<P>,
	props: (exit: Exit<T>) => P,
	steps: readonly Step[],
) =>
	drive(
		open((stdin, stdout) =>
			presentView({
				io: { stdin, stdout, stderr: stdout },
				refusal: 'needs a terminal',
				view: () => Promise.resolve(view),
				props,
			}),
		),
		steps,
	);

/** What the dialog ran for `keys`, sent in one write. */
async function ranOn(keys: string) {
	const ran: string[] = [];
	const { screen } = await driven(
		Ask,
		(exit: Exit<string>) => ({
			onRan: (what: string) => {
				ran.push(what);
				exit.done(what);
			},
		}),
		[shown('Delete api?', keys)],
	);
	return { ran, screen };
}

interface Keyed {
	readonly asking: boolean;
	readonly ran: readonly string[];
}

/** Closes the dialog, noting which answer closed it. */
const answered =
	(what: string) =>
	(now: Keyed): Keyed => ({ asking: false, ran: [...now.ran, what] });

/** A screen that opens the dialog on `d` and closes it by its answer. */
function Opener({
	onEnd,
}: {
	readonly onEnd: (ran: readonly string[]) => void;
}): ReactNode {
	const table: KeyTable<Keyed> = now => [
		...(now.asking
			? dialogKeys({
					onConfirm: answered('confirm'),
					onCancel: answered('cancel'),
				})(now)
			: [
					{
						keys: ['d'],
						does: 'deletes',
						act: (state: Keyed) => ({ ...state, asking: true }),
					},
				]),
		{
			keys: ['q'],
			does: 'quits',
			act: state => {
				onEnd(state.ran);
				return STOP;
			},
		},
	];

	const [state] = useKeyed({ asking: false, ran: [] }, table);
	return state.asking ? (
		<Dialog
			title='Delete api?'
			hints={hintsOf(table(state))}
		>
			<Text>Its logs go too.</Text>
		</Dialog>
	) : (
		<Text>{`ran ${state.ran.length}`}</Text>
	);
}

/** What the screen ran when `keys` opened and answered it in one write. */
async function openedOn(keys: string) {
	const { result } = await driven(
		Opener,
		(exit: Exit<readonly string[]>) => ({
			onEnd: (ran: readonly string[]) => exit.done(ran),
		}),
		[shown('ran 0', keys), shown('ran 1', `${ENTER}q`)],
	);
	return result;
}

interface PagesProps {
	readonly onDrawn: (body: string) => void;
	readonly onEnd: (at: number) => void;
}

function Body({
	name,
	onDrawn,
}: {
	readonly name: string;
	readonly onDrawn: (body: string) => void;
}): ReactNode {
	useEffect(() => {
		onDrawn(name);
	}, []);
	return <Text>{name}</Text>;
}

/** The six tabs on a screen whose table is theirs and `q`. */
function Pages({ onDrawn, onEnd }: PagesProps): ReactNode {
	const [at] = useKeyed(0, now => [
		...tabsKeys(NAMES.length)(now),
		{
			keys: ['q'],
			does: 'quits',
			act: () => {
				onEnd(now);
				return STOP;
			},
		},
	]);
	return (
		<Tabs
			tabs={tabs.map((tab, past) => ({
				...tab,
				body: (
					<Body
						name={`body ${past + 1}`}
						onDrawn={onDrawn}
					/>
				),
			}))}
			at={at}
			width={THREE}
		/>
	);
}

/** Drives the tabs, answering the bodies mounted, in order. */
async function paged(steps: readonly Step[]) {
	const bodies: string[] = [];
	const { result } = await driven(
		Pages,
		(exit: Exit<number>) => ({
			onDrawn: (body: string) => bodies.push(body),
			onEnd: (at: number) => exit.done(at),
		}),
		steps,
	);
	return { bodies, at: result };
}

/**
 * The label row under a theme whose accent is magenta, as a terminal
 * with colours shows it. Ink fixes its colour level at import, so a
 * child process draws it.
 */
function coloured(): string {
	const from = (path: string) =>
		JSON.stringify(join(import.meta.dir, path));

	const script = `
		import { renderToString } from 'ink';
		import { createElement } from 'react';
		import { Tabs } from ${from('../molecules/Tabs.tsx')};
		import { ThemeScope } from ${from('../theme.tsx')};
		const tabs = ['one', 'two'].map(id => ({ id, label: id, body: null }));
		process.stdout.write(renderToString(createElement(
			ThemeScope,
			{ theme: { accent: 'magenta' } },
			createElement(Tabs, { tabs, at: 1, width: 20 }),
		)));
	`;
	const child = Bun.spawnSync([process.execPath, '-e', script], {
		cwd: import.meta.dir,
		env: { ...process.env, FORCE_COLOR: '3' },
	});
	if (child.exitCode !== 0) throw new Error(child.stderr.toString());
	return child.stdout.toString();
}

describe('a dialog confirms and cancels', () => {
	test('runs onConfirm once for enter, however many arrive at once', async () => {
		const { ran } = await ranOn(`${ENTER}${ENTER}`);
		expect(ran).toEqual(['confirm']);
	});

	test('runs onCancel once for esc', async () => {
		const { ran } = await ranOn(ESCAPE);
		expect(ran).toEqual(['cancel']);
	});

	test('closes by the state it answers, opened and answered in one write', async () => {
		expect(await openedOn(`d${ENTER}`)).toEqual(['confirm']);
		expect(await openedOn(`d${ESCAPE}`)).toEqual(['cancel']);
	});

	test('keeps both keys on a hint line however narrow', () => {
		const table = dialogKeys<number>({
			onConfirm: () => STOP,
			onCancel: () => STOP,
		});
		expect(hintsWithin(table(0), 1)).toEqual([
			['enter', 'confirms'],
			['esc', 'cancels'],
		]);
	});

	test('frames its title and body over a hint row naming both keys', async () => {
		const { screen } = await ranOn(ESCAPE);
		expect(screen).toContain('│ Delete api?');
		expect(screen).toContain('│ Its logs go too.');
		expect(screen).toContain('│ enter deletes it · esc keeps it');
	});

	test('says confirms and cancels where neither is named', () => {
		const table = dialogKeys<number>({
			onConfirm: () => STOP,
			onCancel: () => STOP,
		});
		expect(hintsOf(table(0))).toEqual([
			['enter', 'confirms'],
			['esc', 'cancels'],
		]);
	});

	test('cuts its rows at a width narrower than they are', () => {
		const lines = linesOf(
			<Dialog
				title='Delete every one of them?'
				hints={[
					['enter', 'confirms'],
					['esc', 'cancels'],
				]}
			>
				<Text wrap='truncate-end'>Their logs go too, for good.</Text>
			</Dialog>,
			16,
		);
		expect(lines).toHaveLength(5);
		expect(widest(lines)).toBeLessThanOrEqual(16);
		expect(lines[1]).toBe('│ Delete ever… │');
	});
});

describe('tabs keep the selected one in view', () => {
	test('scrolls the labels past the third, … standing for what is hidden', () => {
		expect([0, 1, 2, 3, 4, 5].map(at => labelsAt(at))).toEqual([
			'tab-1  tab-2  tab-3  …',
			'tab-1  tab-2  tab-3  …',
			'tab-1  tab-2  tab-3  …',
			'…  tab-2  tab-3  tab-4  …',
			'…  tab-3  tab-4  tab-5  …',
			'…  tab-4  tab-5  tab-6',
		]);
	});

	test('draws every label where the width holds them all', () => {
		expect(labelsAt(5, 40)).toBe(
			'tab-1  tab-2  tab-3  tab-4  tab-5  tab-6',
		);
	});

	test('draws the selected label alone, cut, where no … fits beside it', () => {
		expect(labelsAt(2, 6)).toBe('tab-3');
		expect(labelsAt(2, 4)).toBe('tab…');
	});

	test('draws one … where there is room for one and not two', () => {
		expect([8, 10].map(width => labelsAt(2, width))).toEqual([
			'…  tab-3',
			'…  tab-3',
		]);
	});

	test('steps from the tab drawn when at is past the end of a shrunk list', () => {
		const [binding] = tabsKeys(3)(4);
		expect(labelsAt(4, THREE, tabs.slice(0, 3))).toBe(
			labelsAt(2, THREE, tabs.slice(0, 3)),
		);
		expect(binding?.act(4, { key: 'right' })).toBe(0);
		expect(binding?.act(4, { key: 'left' })).toBe(1);
		expect(binding?.act(-1, { key: 'right' })).toBe(1);
	});

	test('measures a label by the columns it takes', () => {
		const wide = ['設定', '履歴', '詳細'].map(label => ({
			id: label,
			label,
			body: null,
		}));
		expect(labelsAt(2, 9, wide)).toBe('…  詳細');
	});

	test('keeps every line within a width narrower than the body', () => {
		const lines = linesOf(
			<Tabs
				tabs={[
					{
						id: 'long',
						label: 'a label longer than the width',
						body: (
							<Text wrap='truncate-end'>
								a body longer than the width
							</Text>
						),
					},
				]}
				at={0}
				width={12}
			/>,
		);
		expect(lines).toEqual(['a label lon…', 'a body long…']);
	});

	test('holds a selection past either end to the nearest tab, and draws nothing for no tabs', () => {
		expect(labelsAt(9)).toBe(labelsAt(5));
		expect(labelsAt(-1)).toBe(labelsAt(0));
		expect(
			linesOf(
				<Tabs
					tabs={[]}
					at={0}
					width={10}
				/>,
			),
		).toEqual(['']);
	});

	test('moves with ← → and tab, wrapping at both ends, drawing the selected body alone', async () => {
		const { bodies, at } = await paged([
			shown('body 1', LEFT),
			shown('body 6', RIGHT),
			drawn('body 1', TAB, 2),
			shown('body 2', RIGHT),
			shown('body 3', 'q'),
		]);
		expect(at).toBe(2);
		expect(bodies).toEqual([
			'body 1',
			'body 6',
			'body 1',
			'body 2',
			'body 3',
		]);
	});

	test('leaves its keys to the screen where there is one tab or none', () => {
		expect(tabsKeys(1)(0)).toEqual([]);
		expect(tabsKeys(0)(0)).toEqual([]);
		expect(hintsOf(tabsKeys(2)(0))).toEqual([['←→ tab', 'switches']]);
	});

	test('draws the selected label bold in the accent and the others dim', () => {
		const row = coloured();
		expect(row).toContain('\u001b[2mone');
		expect(row).toContain('\u001b[1m\u001b[35mtwo');
	});
});
