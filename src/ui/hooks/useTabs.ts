import type { KeyTable } from '../keys.ts';

/** The tab of `count` that `at` selects: past either end, the nearest. */
export const tabAt = (at: number, count: number): number =>
	Math.min(Math.max(0, at), count - 1);

/**
 * The keys that move the selection over `count` tabs: ← → and tab,
 * wrapping at both ends from the tab `tabAt` selects. Under two tabs it
 * lists none, which leaves those keys to the screen.
 */
export function tabsKeys(count: number): KeyTable<number> {
	return () =>
		count < 2
			? []
			: [
					{
						keys: ['left', 'right', 'tab'],
						does: 'switches',
						act: (at, press) => {
							const step =
								'key' in press && press.key === 'left' ? -1 : 1;
							return (tabAt(at, count) + step + count) % count;
						},
					},
				];
}
