import { describe, expect, test } from 'bun:test';

import { once } from 'es-toolkit/function';
import { render, renderToString } from 'ink';
import {
	atom,
	createStore,
	getDefaultStore,
	Provider,
	useAtomValue,
} from 'jotai';
import { memo } from 'react';
import type { ReactNode } from 'react';

import {
	drive,
	open,
	screen,
	shown,
	terminal,
} from '../../testing/index.ts';
import { LOOKS } from '../glyphs.ts';
import { checklistView, presentView } from '../screen.ts';
import {
	DEFAULT_THEME,
	themeAtom,
	themeOf,
	ThemeScope,
	useTheme,
} from '../theme.tsx';
import type { PartialTheme, Theme } from '../theme.tsx';
import {
	drawings,
	FIRST,
	OVERRIDE,
	SECOND,
	TONES,
} from './theme-scenes.tsx';

const ENTER = '\r';

const BOLD = '\u001b[1m';

const BOLD_OFF = '\u001b[22m';

const COLOR_OFF = '\u001b[39m';

/** The code a terminal takes for each colour the scenes draw in. */
const CODES: Readonly<Record<string, string>> = {
	red: '\u001b[31m',
	green: '\u001b[32m',
	yellow: '\u001b[33m',
	blue: '\u001b[34m',
	magenta: '\u001b[35m',
	cyan: '\u001b[36m',
};

const { red, green, yellow, blue, magenta, cyan } = CODES;

/** The scenes as a terminal with colours shows them, drawn once. */
const drawn = once(drawings);

/** `text` as Ink writes it in `color`, plain under none. */
const colored = (text: string, color: string | undefined): string =>
	color === undefined ? text : `${CODES[color]}${text}${COLOR_OFF}`;

/** The theme a component reads under `scopes`, the outermost first. */
function themeUnder(...scopes: readonly PartialTheme[]): Theme {
	const seen: Theme[] = [];

	function Reads(): ReactNode {
		seen.push(useTheme());
		return null;
	}

	renderToString(
		scopes.reduceRight<ReactNode>(
			(inside, theme) => (
				<ThemeScope theme={theme}>{inside}</ThemeScope>
			),
			<Reads />,
		),
	);
	const [theme] = seen;
	if (theme === undefined) throw new Error('nothing read the theme');
	return theme;
}

/** Presents a checklist of one chore under `theme`, and confirms it. */
const presented = (pointed: string, theme?: PartialTheme) =>
	drive(
		open((stdin, stdout) =>
			presentView({
				io: { stdin, stdout, stderr: stdout },
				refusal: 'needs a terminal',
				view: checklistView,
				theme,
				props: exit => ({
					title: 'chores',
					items: [{ name: 'dishes' }],
					initial: (): ReadonlySet<string> => new Set(),
					onQuit: () => exit.interrupt(),
					onConfirm: () => {
						exit.done(undefined);
						return undefined;
					},
				}),
			}),
		),
		[shown(pointed, ENTER)],
	);

describe('the theme', () => {
	test('a theme overrides tones and the pointer', () => {
		const { overridden } = drawn();
		expect(overridden.Status).toBe(`${magenta}! down${COLOR_OFF}`);
		expect(overridden.StatusRow).toBe(
			`${BOLD}${blue}▸ api    worker    ${BOLD_OFF}${magenta}! down  ${COLOR_OFF}  exited 1`,
		);
		expect(overridden.PointedWindow).toBe(
			`  one\n${BOLD}${blue}▸ two${COLOR_OFF}${BOLD_OFF}`,
		);
		expect(overridden.StatusIcon).toBe(`${magenta}!${COLOR_OFF}`);
	});

	test('a partial theme falls back to the default', () => {
		const { before, unset, overridden } = drawn();
		expect(overridden['Status of a tone left out']).toBe(
			`${green}● up${COLOR_OFF}`,
		);
		expect(overridden['Notice of a colour left out']).toBe(
			`${yellow}late${COLOR_OFF}`,
		);
		expect(unset).toEqual(before);
		expect(themeUnder({})).toEqual(DEFAULT_THEME);
		expect(themeOf({})).toEqual(DEFAULT_THEME);
		expect(themeOf(OVERRIDE)).toEqual({
			...DEFAULT_THEME,
			looks: {
				...DEFAULT_THEME.looks,
				failed: { glyph: '!', color: 'magenta' },
			},
			pointer: { glyph: DEFAULT_THEME.pointer.glyph, color: 'blue' },
		});
	});

	test('a partial theme falls back to the default, a glyph set alone keeping its colour', () => {
		const { looks, separator } = themeOf({
			looks: { failed: { glyph: '!' }, ready: { color: undefined } },
			separator: ' | ',
		});
		expect(looks.failed).toEqual({ glyph: '!', color: 'red' });
		expect(looks.ready).toEqual({ glyph: '●', color: undefined });
		expect(separator).toBe(' | ');
	});

	test('a partial theme falls back to the default, where a token is given as undefined', () => {
		expect(
			themeOf({
				looks: { failed: { glyph: undefined } },
				pointer: { glyph: undefined },
				separator: undefined,
				accent: undefined,
				warning: undefined,
				sources: undefined,
			}),
		).toEqual(DEFAULT_THEME);
	});

	test('a theme sets the accent, the warning, the separator and the source colours', () => {
		const { retoned } = drawn();
		expect(retoned.Link).toContain(`${BOLD}${magenta}docs${COLOR_OFF}`);
		expect(retoned['Notice warning']).toBe(`${red}late${COLOR_OFF}`);
		expect(retoned['Notice info']).toBe(`${magenta}copied${COLOR_OFF}`);
		expect(retoned.KeyHelp).toContain('keys | ? or q closes');
		const logs = retoned.LogViewer ?? '';
		expect(logs).toContain(`${blue}1 api${COLOR_OFF}`);
		expect(logs).toContain(`${blue}3 db${COLOR_OFF}`);
		expect(logs).toContain(`${green}4 cache${COLOR_OFF}`);
		expect(logs).toContain(`${blue}db${COLOR_OFF} `);
		expect(logs).toContain(`${red}failed${COLOR_OFF}`);
		expect(logs).toContain(' | following | ');
		expect(logs).not.toContain(' · filtered');
		expect(logs).not.toContain(yellow);
	});

	test.each(TONES)('a status icon draws its tone: %s', tone => {
		const icon = drawn().icons[tone] ?? '';
		const { glyph, color } = LOOKS[tone];
		expect(icon).toBe(colored(glyph, color));
		expect(Bun.stringWidth(icon)).toBe(1);
	});

	test('a theme stays within its scope', () => {
		expect(drawn().scoped['two scopes and none']).toBe(
			[
				`${BOLD}${blue}> api  ${BOLD_OFF}${magenta}1${COLOR_OFF}`,
				`${BOLD}${yellow}* api  ${BOLD_OFF}${green}2${COLOR_OFF}`,
				`${BOLD}${cyan}▸ api  ${BOLD_OFF}${red}✗${COLOR_OFF}`,
			].join('\n'),
		);
		expect(themeUnder()).toEqual(DEFAULT_THEME);
	});

	test("a theme stays within its scope, a write to Jotai's default store theming nothing", () => {
		const store = getDefaultStore();
		store.set(themeAtom, FIRST);
		try {
			expect(themeUnder()).toEqual(DEFAULT_THEME);
			expect(themeUnder(SECOND).pointer.glyph).toBe('*');
		} finally {
			store.set(themeAtom, {});
		}
	});

	test("a theme stays within its scope, a program's own atoms and providers left as they were", () => {
		const countAtom = atom(0);
		const store = getDefaultStore();
		store.set(countAtom, 7);
		const seen: (number | string)[] = [];

		function Reads(): ReactNode {
			seen.push(useAtomValue(countAtom), useTheme().pointer.glyph);
			return null;
		}

		try {
			renderToString(
				<ThemeScope theme={FIRST}>
					<Reads />
					<Provider store={createStore()}>
						<Reads />
					</Provider>
				</ThemeScope>,
			);
		} finally {
			store.set(countAtom, 0);
		}
		expect(seen).toEqual([7, '>', 0, '>']);
	});

	test('a theme stays within its scope, a scope drawing a changed theme at once and an equal one never again', async () => {
		const each: string[] = [];
		const kept: string[] = [];

		function Each(): ReactNode {
			each.push(useTheme().pointer.glyph);
			return null;
		}

		const Kept = memo(function Kept(): ReactNode {
			kept.push(useTheme().pointer.glyph);
			return null;
		});

		const scoped = (theme: PartialTheme): ReactNode => (
			<ThemeScope theme={theme}>
				<Each />
				<Kept />
			</ThemeScope>
		);

		const app = render(scoped(FIRST), {
			stdin: terminal(),
			stdout: screen(),
			patchConsole: false,
		});
		try {
			app.rerender(scoped(structuredClone(FIRST)));
			await Bun.sleep(0);
			expect(each).toEqual(['>', '>']);
			expect(kept).toEqual(['>']);
			app.rerender(scoped(SECOND));
			await Bun.sleep(0);
		} finally {
			app.unmount();
		}
		// No draw after the change reads the theme before it.
		expect(new Set(each.slice(2))).toEqual(new Set(['*']));
		expect(new Set(kept.slice(1))).toEqual(new Set(['*']));
	});

	test('a theme stays within its scope, a scope inside another starting from the default', () => {
		const inner = themeUnder(FIRST, { separator: ' | ' });
		expect(inner).toEqual({ ...DEFAULT_THEME, separator: ' | ' });
	});

	test('a theme stays within its scope, each screen presented drawing its own', async () => {
		const first = await presented('> [ ] dishes', FIRST);
		const second = await presented('* [ ] dishes', SECOND);
		const plain = await presented('▸ [ ] dishes');
		expect(first.screen).not.toContain('▸');
		expect(second.screen).not.toContain('>');
		expect(plain.screen).not.toContain('*');
	});
});
