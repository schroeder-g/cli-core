import { object } from '@optique/core/constructs';
import { multiple } from '@optique/core/modifiers';
import { argument, command } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';
import type { ValueParser } from '@optique/core/valueparser';

import { overriding } from '../../args/copy.ts';
import { doc } from '../command.ts';

/** The leaf that opens the builder, unless the program names another. */
export const BUILDER = 'i';

const BUILDER_GROUP = 'The group to build a command at.';

/**
 * A word of the builder's path, completed from the groups' names: any
 * word passes, as an operand may stand among them.
 */
function groupWord(
	groupNames: readonly string[],
): ValueParser<'sync', string> {
	return overriding(string({ metavar: 'GROUP' }), {
		*suggest(prefix: string) {
			for (const text of groupNames)
				if (text.startsWith(prefix)) yield { kind: 'literal', text };
		},
	});
}

/**
 * The leaf that opens the builder at the groups `groupNames` name. The
 * builder opens at a group, so a program of leaves alone has no builder
 * leaf: nothing for it to open at, and Optique refuses a choice over no
 * names.
 */
export const builderOf = (
	builderLeaf: string,
	groupNames: readonly string[],
) =>
	groupNames.length === 0
		? []
		: [
				command(
					builderLeaf,
					object({
						builder: multiple(
							argument(groupWord(groupNames), {
								description: doc(BUILDER_GROUP),
							}),
						),
					}),
					{
						description: doc(
							'Build a command interactively, at a group.',
						),
					},
				),
			];
