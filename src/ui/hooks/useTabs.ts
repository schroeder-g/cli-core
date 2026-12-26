import type { KeyTable } from '../keys.ts';

/**
 * The keys that move the selection over `count` tabs: ← → and tab,
 * wrapping at both ends. Under two tabs it lists none, which leaves
 * those keys to the screen.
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
							return (at + step + count) % count;
						},
					},
				];
}
