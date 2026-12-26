import { mapValues, omitBy } from 'es-toolkit/object';
import { isEqual, isUndefined } from 'es-toolkit/predicate';
import { atom, createStore, useAtomValue } from 'jotai';
import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { LOOKS, POINTER, SEPARATOR } from './glyphs.ts';
import type { Look, Tone } from './glyphs.ts';

/**
 * The colours and glyphs the components draw with. A colour is one
 * Ink's `Text` takes: a name such as `red` or `cyanBright`, `#rrggbb`,
 * `rgb(r, g, b)` or `ansi256(n)`; any other string draws plain. A glyph
 * is one cell wide: rows keep their columns by counting it as one.
 */
export interface Theme {
	/** How each tone reads: its glyph and its colour. */
	readonly looks: Readonly<Record<Tone, Look>>;
	/** What the pointed row opens with, and the colour that row takes. */
	readonly pointer: Look;
	/**
	 * How two things on one line keep apart. A hint line keeps
	 * `SEPARATOR` whatever this says.
	 */
	readonly separator: string;
	/** The colour of what stands out: a link, a notice that informs. */
	readonly accent: string;
	/** The colour of what asks to be read: a notice that warns. */
	readonly warning: string;
	/** The colours a list of sources takes, in order, then over again. */
	readonly sources: readonly string[];
}

/**
 * The part of a theme a program sets: a tone's glyph or colour alone,
 * the pointer's, or any other token. What it leaves out, or gives as
 * `undefined`, is the default's, but for a look's `color`, where
 * `undefined` draws that look plain.
 */
export type PartialTheme = Partial<Omit<Theme, 'looks' | 'pointer'>> & {
	readonly looks?: Readonly<Partial<Record<Tone, Partial<Look>>>>;
	readonly pointer?: Partial<Look>;
};

/** What a component draws with under no `ThemeScope`. */
export const DEFAULT_THEME: Theme = {
	looks: LOOKS,
	pointer: { glyph: POINTER, color: 'cyan' },
	separator: SEPARATOR,
	accent: 'cyan',
	warning: 'yellow',
	sources: ['cyan', 'green', 'magenta', 'yellow', 'blue', 'red'],
};

/** `look` with what `set` gives: its glyph if any, its colour if named. */
const lookOver = (look: Look, set: Partial<Look> = {}): Look => ({
	glyph: set.glyph ?? look.glyph,
	color: 'color' in set ? set.color : look.color,
});

/** The whole theme `set` makes: what it sets, over the default. */
export function themeOf({
	looks = {},
	pointer,
	...tokens
}: PartialTheme): Theme {
	return {
		...DEFAULT_THEME,
		...omitBy(tokens, isUndefined),
		looks: mapValues(DEFAULT_THEME.looks, (look, tone) =>
			lookOver(look, looks[tone]),
		),
		pointer: lookOver(DEFAULT_THEME.pointer, pointer),
	};
}

/**
 * What a scope's theme sets over the default, in the store that scope
 * makes. No component reads it from any other store, Jotai's default
 * store among them, so a write there themes nothing.
 */
export const themeAtom = atom<PartialTheme>({});

/** A store's theme whole. */
const wholeAtom = atom(get => themeOf(get(themeAtom)));

type Store = ReturnType<typeof createStore>;

/**
 * The store the nearest scope made; under no scope, one that nothing
 * writes. Only `useTheme` reads it, so a scope leaves a program's own
 * atoms, and its own Jotai providers, as they were.
 */
const ScopeStore = createContext<Store>(createStore());

/**
 * Draws `children` with `theme` over the default theme. The theme is
 * held in a store this scope makes, so it reaches nothing outside the
 * scope, and a scope inside another starts from the default again. A
 * theme that changes is drawn at once, and one equal to the last, a
 * new object or not, draws nothing again.
 */
export function ThemeScope({
	theme,
	children,
}: {
	readonly theme: PartialTheme;
	readonly children: ReactNode;
}): ReactNode {
	const [held, setHeld] = useState(theme);
	if (held !== theme && !isEqual(held, theme)) setHeld(theme);
	const store = useMemo(() => {
		const made = createStore();
		made.set(themeAtom, held);
		return made;
	}, [held]);
	return <ScopeStore value={store}>{children}</ScopeStore>;
}

/** The theme of the nearest `ThemeScope`, or the default under none. */
export const useTheme = (): Theme =>
	useAtomValue(wholeAtom, { store: useContext(ScopeStore) });
