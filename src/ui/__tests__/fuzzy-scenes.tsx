import { drive, matching, open, shown } from '../../testing/index.ts';
import type { Driven, Step } from '../../testing/index.ts';
import { FuzzyPicker } from '../FuzzyPicker.tsx';
import type { PickRow, PickViewProps } from '../PickView.tsx';
import { presentView } from '../screen.ts';
import type { Exit } from '../screen.ts';
import type { PartialTheme } from '../theme.tsx';

/** Where Ink starts a frame's bytes. */
const FRAME_START = '\u001b[?2026h';

const ESCAPE = '\u001b';

export const TITLE = 'nt git';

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

/** The last frame drawn, from its title on. */
export const lastFrame = (screen: string): string =>
	screen.slice(screen.lastIndexOf(TITLE));

/**
 * Opens a fuzzy picker over `ROWS`, or `props`' rows, and drives it;
 * the result is the word picked, or undefined once cancelled.
 */
export const picking = async (
	steps: readonly Step[],
	props: Partial<PickViewProps> = {},
	size?: { readonly rows?: number; readonly columns?: number },
	theme?: PartialTheme,
): Promise<Driven<string | undefined>> =>
	drive(
		open(
			(stdin, stderr): Promise<string | undefined> =>
				presentView({
					io: { stdin, stdout: stderr, stderr },
					refusal: 'needs a terminal',
					view: async () => FuzzyPicker,
					props: (exit: Exit<string | undefined>) => ({
						title: TITLE,
						header: ['command', 'about'],
						rows: ROWS,
						onPick: word => exit.done(word),
						onCancel: () => exit.done(undefined),
						...props,
					}),
					theme,
					onStderr: true,
				}),
			size,
		),
		steps,
	);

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

/**
 * The last frame a picker under `ACCENTED` draws for `st`, its first
 * column set right, as a terminal with colours shows it. Ink writes no
 * colour off a terminal and fixes that when it loads, so the picker is
 * driven in a process told to colour.
 */
export function accented(): string {
	const { stdout, stderr, exitCode } = Bun.spawnSync(
		['bun', import.meta.path],
		{ env: { PATH: process.env.PATH, FORCE_COLOR: '3' } },
	);
	if (exitCode !== 0) throw new Error(stderr.toString());
	return JSON.parse(stdout.toString()) as string;
}

if (import.meta.main) {
	const { raw } = await picking(
		[shown('commit', 'st'), ranked('st', 'status', ESCAPE)],
		{ align: ['right'] },
		undefined,
		ACCENTED,
	);
	console.log(JSON.stringify(raw.slice(raw.lastIndexOf(FRAME_START))));
}
