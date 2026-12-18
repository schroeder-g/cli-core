import { object } from '@optique/core/constructs';
import { multiple } from '@optique/core/modifiers';
import { argument, command } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';
import type { ValueParser } from '@optique/core/valueparser';

import { overriding } from '../../args/copy.ts';
import { doc } from '../command.ts';

/**
 * The name of the leaf that opens the builder, where a program's
 * `builder` names none.
 */
export const BUILDER = 'i';

const BUILDER_GROUP = 'The group to build a command at.';

/**
 * Completes from `groupNames` but accepts any word, since an operand
 * may stand among the group names on the builder's path.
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
 * Empty for a program with no groups, since the builder opens at a
 * group.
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
