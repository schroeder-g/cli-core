import { widthOf } from '../core/text.ts';
import { SEPARATOR } from './glyphs.ts';

/** A key and what it does. */
export type Hint = readonly [key: string, does: string];

/** The move keys, as every list screen names them. */
export const MOVE: Hint = ['↑↓ j k', 'move'];

export const QUIT: Hint = ['q', 'quits'];

/** The keys every checklist screen names first. */
export const CHECKLIST: readonly Hint[] = [
	MOVE,
	['space', 'toggles'],
	['a', 'all'],
];

/** The leaving key of a screen another screen opened: q goes back. */
export const back = (to: string): Hint => ['q', `back to ${to}`];

/** A screen's hint line as text: each key and what it does, apart. */
export const hintLine = (hints: readonly Hint[]): string =>
	hints.map(([key, does]) => `${key} ${does}`).join(SEPARATOR);

/** The columns a screen's hint line takes. */
export const hintWidth = (hints: readonly Hint[]): number =>
	widthOf([hintLine(hints)], line => line);
