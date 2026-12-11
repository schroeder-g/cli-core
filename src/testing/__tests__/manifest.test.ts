import { describe, expect, test } from 'bun:test';

import { builders } from '../../core/builders.ts';
import type { Context, GroupManifest } from '../../core/command.ts';
import type { LazyGroup } from '../../core/program.ts';
import { assertManifest } from '../index.ts';

const MANIFEST: GroupManifest = {
	name: 'infra',
	description: 'A group loaded on demand.',
	leaves: { up: 'Bring it up.', down: 'Take it down.' },
};

const { leaf, group } = builders<Context>();

const nothing = () => ({ steps: [] });

const asked: (readonly string[])[] = [];

const lazy = (manifest: GroupManifest): LazyGroup<Context> => ({
	manifest,
	load: words => {
		asked.push(words);
		return group({
			name: 'infra',
			description: 'A group loaded on demand.',
			commands: [
				leaf({
					name: 'up',
					description: 'Bring it up.',
					plan: nothing,
				}),
				leaf({
					name: 'down',
					description: 'Take it down.',
					plan: nothing,
				}),
			],
		});
	},
});

const failure = async (pending: Promise<void>): Promise<string> =>
	pending.then(
		() => 'passed',
		(error: unknown) => (error instanceof Error ? error.message : ''),
	);

describe('assertManifest', () => {
	test('passes a manifest that is the group it loads, as its help page shows it', async () => {
		expect(await failure(assertManifest(lazy(MANIFEST)))).toBe(
			'passed',
		);
		const { leaves, description, name } = MANIFEST;
		expect(
			await failure(
				assertManifest(lazy({ leaves, description, name })),
			),
		).toBe('passed');
	});

	test('loads the group for its own path', async () => {
		asked.length = 0;
		await assertManifest(lazy(MANIFEST));
		expect(asked).toEqual([['infra']]);
	});

	test('fails a manifest whose name, description, leaves or their order differ, showing both', async () => {
		const differing: readonly GroupManifest[] = [
			{ ...MANIFEST, name: 'infrastructure' },
			{ ...MANIFEST, description: 'Loaded later.' },
			{ ...MANIFEST, leaves: { up: 'Bring it up.' } },
			{ ...MANIFEST, leaves: { up: 'Bring it up.', down: 'Down.' } },
			{
				...MANIFEST,
				leaves: { down: 'Take it down.', up: 'Bring it up.' },
			},
		];
		for (const manifest of differing)
			expect(await failure(assertManifest(lazy(manifest)))).toBe(
				`the manifest of ${manifest.name} is not the group it loads:\nmanifest: ${JSON.stringify(manifest)}\nloaded:   ${JSON.stringify(MANIFEST)}`,
			);
	});
});
