import { drive, matching, open, shown } from '../../testing/index.ts';
import type {
	Driven,
	Step,
	TerminalOutput,
} from '../../testing/index.ts';
import { fuzzyKept } from '../fuzzy.ts';
import { FuzzyPicker } from '../FuzzyPicker.tsx';
import type { PickRow, PickViewProps } from '../PickView.tsx';
import { presentView } from '../screen.ts';
import type { Exit, LazyView } from '../screen.ts';
import type { PartialTheme } from '../theme.tsx';

/** Where Ink starts a frame's bytes. */
const FRAME_START = '\u001b[?2026h';

const ESCAPE = '\u001b';

export const TITLE = 'nt git';

/** Longer than a scene takes to end. */
const LATE_MS = 2000;

/**
 * A theme whose accent is not the pointed row's colour, so a mark
 * shows which token it read.
 */
const ACCENTED: PartialTheme = { accent: 'magenta' };

/**
 * For `st`: `status` opens with it, `last` and `list` hold it
 * together, `reset` holds it apart, and `commit` holds no `s`.
 */
export const ROWS: readonly PickRow[] = [
	{ word: 'reset', cells: ['reset', 'move the branch'] },
	{ word: 'last', cells: ['last', 'show the last commit'] },
	{ word: 'status', cells: ['status', 'what changed'] },
	{ word: 'list', cells: ['list', 'every branch'] },
	{ word: 'commit', cells: ['commit', 'record what changed'] },
];

/** The terminal the last picker opened draws on. */
export const drawing: { screen?: TerminalOutput } = {};

/** The last frame drawn, from `title` on. */
export const frameFrom =
	(title: string) =>
	(screen: string): string =>
		screen.slice(screen.lastIndexOf(title));

/**
 * A driver of `view` over `base`: it opens the view with `props` over
 * them, on a terminal of `size` and under `theme`, and drives it; the
 * result is the word picked, or undefined once cancelled.
 */
export const pickingOver =
	(
		view: LazyView<PickViewProps>,
		base: Omit<PickViewProps, 'onPick' | 'onCancel'>,
	) =>
	async (
		steps: readonly Step[],
		props: Partial<PickViewProps> = {},
		size?: { readonly rows?: number; readonly columns?: number },
		theme?: PartialTheme,
	): Promise<Driven<string | undefined>> =>
		drive(
			open((stdin, stderr): Promise<string | undefined> => {
				drawing.screen = stderr;
				return presentView({
					io: { stdin, stdout: stderr, stderr },
					refusal: 'needs a terminal',
					view,
					props: (exit: Exit<string | undefined>) => ({
						...base,
						onPick: word => exit.done(word),
						onCancel: () => exit.done(undefined),
						...props,
					}),
					theme,
					onStderr: true,
				});
			}, size),
			steps,
		);

export const lastFrame = frameFrom(TITLE);

/** Drives a fuzzy picker over `ROWS`, or `props`' rows. */
export const picking = pickingOver(async () => FuzzyPicker, {
	title: TITLE,
	header: ['command', 'about'],
	rows: ROWS,
});

/** Once the picker has drawn `query`'s rows, `pointed` the first. */
export const ranked = (
	query: string,
	pointed: string,
	key: string,
): Step =>
	matching(
		new RegExp(`query ${query}[^]*▸ +${pointed}`),
		key,
		lastFrame,
	);

/** A picker to draw in colour: how it is driven, and its props. */
interface Scene {
	readonly steps: readonly Step[];
	readonly props?: Partial<PickViewProps>;
}

const SCENES = {
	/** `st` typed, the first column set right. */
	ranked: {
		steps: [shown('commit', 'st'), ranked('st', 'status', ESCAPE)],
		props: { align: ['right'] },
	},
	/** After `st`, a query the judge stands aside from. */
	aside: {
		steps: [
			shown('commit', 'st'),
			ranked('st', 'status', 'x'),
			shown('stood aside', ESCAPE),
		],
		props: {
			keptBy: query =>
				query.endsWith('x')
					? { words: null, notice: 'stood aside' }
					: fuzzyKept(ROWS)(query),
		},
	},
	/** After `st`, a query whose answer does not come. */
	pending: {
		steps: [
			shown('commit', 'st'),
			ranked('st', 'status', 'x'),
			shown('query stx', ESCAPE),
		],
		props: {
			keptBy: async query => {
				if (query.endsWith('x')) await Bun.sleep(LATE_MS);
				return fuzzyKept(ROWS)(query);
			},
		},
	},
	/** Marks before the first cell, in it and past it, set right. */
	bounds: {
		steps: [shown('last', ESCAPE)],
		props: {
			align: ['right'],
			keptBy: () => ({
				words: new Set(['last', 'list']),
				marks: new Map([['list', [-1, 0, 4, 99]]]),
			}),
		},
	},
	/** A mark on the first part of an emoji made of several. */
	cluster: {
		steps: [shown('plain', ESCAPE)],
		props: {
			rows: [
				{ word: 'plain', cells: ['plain', 'text'] },
				{ word: 'dev', cells: ['👩‍💻 dev', 'a person'] },
			],
			keptBy: () => ({
				words: new Set(['plain', 'dev']),
				marks: new Map([['dev', [0]]]),
			}),
		},
	},
} satisfies Record<string, Scene>;

/**
 * The lines of the last frame a scene's picker draws under `ACCENTED`,
 * as a terminal with colours shows them. Ink writes no colour off a
 * terminal and fixes that when it loads, and a picker's rows for a
 * query come of its keys, so the picker is driven in a process told to
 * colour.
 */
export function colored(scene: keyof typeof SCENES): string[] {
	const { stdout, stderr, exitCode } = Bun.spawnSync(
		['bun', import.meta.path, scene],
		{ env: { PATH: process.env.PATH, FORCE_COLOR: '3' } },
	);
	if (exitCode !== 0) throw new Error(stderr.toString());
	return (JSON.parse(stdout.toString()) as string).split('\n');
}

if (import.meta.main) {
	const scenes: Readonly<Record<string, Scene>> = SCENES;
	const { steps, props } = scenes[process.argv[2] ?? ''] ?? {
		steps: [],
	};
	const { raw } = await picking(steps, props, undefined, ACCENTED);
	console.log(JSON.stringify(raw.slice(raw.lastIndexOf(FRAME_START))));
	// A scene's late answer would keep the process waiting.
	process.exit(0);
}
