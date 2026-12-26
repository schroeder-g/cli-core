import { describe, expect, test } from 'bun:test';

import { once } from 'es-toolkit/function';
import { renderToString } from 'ink';
import { getDefaultStore } from 'jotai';
import type { ReactNode } from 'react';

import type { Context } from '../../core/command.ts';
import { invocationOf } from '../../core/resolve.ts';
import {
	drive,
	open,
	shown,
	terminalStreams,
	testContext,
} from '../../testing/index.ts';
import { LOOKS } from '../glyphs.ts';
import { checklistView, picker, presentView } from '../screen.ts';
import {
	DEFAULT_THEME,
	themeAtom,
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

const ESCAPE = '\u001b';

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
		expect(themeUnder(OVERRIDE)).toEqual({
			...DEFAULT_THEME,
			looks: {
				...DEFAULT_THEME.looks,
				failed: { glyph: '!', color: 'magenta' },
			},
			pointer: { glyph: DEFAULT_THEME.pointer.glyph, color: 'blue' },
		});
	});

	test('a partial theme falls back to the default, a glyph set alone keeping its colour', () => {
		const { looks, separator } = themeUnder({
			looks: { failed: { glyph: '!' }, ready: { color: undefined } },
			separator: ' | ',
		});
		expect(looks.failed).toEqual({ glyph: '!', color: 'red' });
		expect(looks.ready).toEqual({ glyph: '●', color: undefined });
		expect(separator).toBe(' | ');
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
		expect(themeUnder(FIRST).pointer).toEqual({
			glyph: '>',
			color: 'blue',
		});
		expect(themeUnder(SECOND).pointer).toEqual({
			glyph: '*',
			color: 'yellow',
		});
		expect(themeUnder()).toEqual(DEFAULT_THEME);
		expect(getDefaultStore().get(themeAtom)).toEqual({});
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

	test('a picker draws its screen with the theme it names', async () => {
		const { stdout } = terminalStreams();
		const { screen } = await drive(
			open((stdin, stderr) => {
				const ctx: Context = testContext('/', {
					stdin,
					stdout,
					stderr,
					invocation: invocationOf('nt', ['notes', 'show'], () => {}),
				});
				return picker({
					choices: () => ['a', 'b'],
					noun: 'note',
					theme: FIRST,
				})(ctx, { metavar: 'NAME', words: ['notes', 'show'] });
			}),
			[shown('> a', ESCAPE)],
		);
		expect(screen).not.toContain('▸');
	});
});
