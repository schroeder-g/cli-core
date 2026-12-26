import { mapValues } from 'es-toolkit/object';
import { atom, createStore, Provider, useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { LOOKS, POINTER, SEPARATOR } from './glyphs.ts';
import type { Look, Tone } from './glyphs.ts';

/** The colours and glyphs every component draws with. */
export interface Theme {
	/** How each tone reads: its glyph and its colour. */
	readonly looks: Readonly<Record<Tone, Look>>;
	/** What the pointed row opens with, and the colour that row takes. */
	readonly pointer: Look;
	/** How two things on one line keep apart. */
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
 * the pointer's, or any other token. What it leaves out is the
 * default's.
 */
export interface PartialTheme {
	readonly looks?: Readonly<Partial<Record<Tone, Partial<Look>>>>;
	readonly pointer?: Partial<Look>;
	readonly separator?: string;
	readonly accent?: string;
	readonly warning?: string;
	readonly sources?: readonly string[];
}

/** What a component draws with under no `ThemeScope`. */
export const DEFAULT_THEME: Theme = {
	looks: LOOKS,
	pointer: { glyph: POINTER, color: 'cyan' },
	separator: SEPARATOR,
	accent: 'cyan',
	warning: 'yellow',
	sources: ['cyan', 'green', 'magenta', 'yellow', 'blue', 'red'],
};

/**
 * What a store's theme sets over the default. A `ThemeScope` sets it in
 * a store of its own; Jotai's default store, one per process, keeps it
 * empty.
 */
export const themeAtom = atom<PartialTheme>({});

/** A store's theme whole: what it sets, over the default. */
const wholeAtom = atom((get): Theme => {
	const { looks = {}, pointer, ...tokens } = get(themeAtom);
	return {
		looks: mapValues(DEFAULT_THEME.looks, (look, tone) => ({
			...look,
			...looks[tone],
		})),
		pointer: { ...DEFAULT_THEME.pointer, ...pointer },
		separator: tokens.separator ?? DEFAULT_THEME.separator,
		accent: tokens.accent ?? DEFAULT_THEME.accent,
		warning: tokens.warning ?? DEFAULT_THEME.warning,
		sources: tokens.sources ?? DEFAULT_THEME.sources,
	};
});

/**
 * Draws `children` with `theme` over the default theme. The theme is
 * held in a store this scope makes, so it reaches nothing outside the
 * scope, and a scope inside another starts from the default again.
 */
export function ThemeScope({
	theme,
	children,
}: {
	readonly theme: PartialTheme;
	readonly children: ReactNode;
}): ReactNode {
	const [store] = useState(() => {
		const made = createStore();
		made.set(themeAtom, theme);
		return made;
	});
	useEffect(() => {
		store.set(themeAtom, theme);
	}, [store, theme]);
	return <Provider store={store}>{children}</Provider>;
}

/** The theme of the nearest `ThemeScope`, or the default under none. */
export const useTheme = (): Theme => useAtomValue(wholeAtom);
