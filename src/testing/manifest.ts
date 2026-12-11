import { formatMessage } from '@optique/core/message';
import type { Message } from '@optique/core/message';
import { getDocPage } from '@optique/core/parser';

import { nameOf } from '../core/command.ts';
import type { Context, GroupManifest } from '../core/command.ts';
import type { LazyGroup } from '../core/program.ts';

const plain = (text: Message | undefined): string =>
	text === undefined
		? ''
		: formatMessage(text, { colors: false, quotes: false });

/**
 * Fails unless `lazy`'s manifest is the group it loads for its own
 * path as that group's help page shows it: its name, its description,
 * and each command's name and description in order.
 */
export async function assertManifest<C extends Context>(
	lazy: LazyGroup<C>,
): Promise<void> {
	const loaded = await lazy.load([lazy.manifest.name]);
	const name = nameOf(loaded);
	const page = await getDocPage(loaded, [name]);
	const shown: GroupManifest = {
		name,
		description: plain(page?.description),
		leaves: Object.fromEntries(
			(page?.sections ?? []).flatMap(({ entries }) =>
				entries.flatMap(({ term, description }) =>
					term.type === 'command'
						? [[term.name, plain(description)]]
						: [],
				),
			),
		),
	};
	const [expected, actual] = [lazy.manifest, shown].map(
		({ name, description, leaves }) =>
			JSON.stringify({ name, description, leaves }),
	);
	if (expected !== actual)
		throw new Error(
			`the manifest of ${lazy.manifest.name} is not the group it loads:\nmanifest: ${expected}\nloaded:   ${actual}`,
		);
}
