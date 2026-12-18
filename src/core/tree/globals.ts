import type { LogLevel } from '@logtape/logtape';
import { merge, object, or } from '@optique/core/constructs';
import { map, optional, withDefault } from '@optique/core/modifiers';
import type { Mode, Parser } from '@optique/core/parser';
import { constant, flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';
import type { Usage } from '@optique/core/usage';
import { verbosity } from '@optique/logtape';

import { offeringFlags } from './completion.ts';
import type { BuilderRequest, Program } from '../spec.ts';
import {
	COMMANDS_SECTION,
	FLAGS_SECTION,
	section,
} from './synopsis.ts';
import {
	argvReader,
	BASE_LEVEL,
	CONFIG_OPTION,
	DRY_RUN_OPTION,
	JSON_OPTION,
	QUIET_FLAGS,
	valuedOptions,
	VERBOSE_LONG,
	VERBOSE_SHORT,
	YES_OPTION,
} from '../argv.ts';
import type { DeclaredGlobals, Reading } from '../argv.ts';
import { doc } from '../command.ts';
import type { Command, Context } from '../command.ts';
import { CONFIG_FILE_DESCRIPTION } from '../config.ts';

/** Undeclared, the flag is not parsed and always reads false. */
const optIn = (
	takes: boolean | undefined,
	name: `--${string}`,
	description: string,
): Parser<'sync', boolean, unknown> =>
	takes === true
		? option(name, { description: doc(description) })
		: constant(false);

const globalsOf = ({ json, yes }: DeclaredGlobals = {}) =>
	object({
		dryRun: option(DRY_RUN_OPTION, {
			description: doc('Print what would run and run nothing.'),
		}),
		json: optIn(json, JSON_OPTION, 'Print the result alone, as JSON.'),
		yes: optIn(yes, YES_OPTION, 'Answer yes to every confirmation.'),
		config: optional(
			option(CONFIG_OPTION, string({ metavar: 'FILE' }), {
				description: doc(CONFIG_FILE_DESCRIPTION),
			}),
		),
		level: withDefault(
			or(
				map(
					flag(...QUIET_FLAGS, {
						description: doc('Log errors only.'),
					}),
					(): LogLevel => 'error',
				),
				verbosity({
					short: VERBOSE_SHORT,
					long: VERBOSE_LONG,
					baseLevel: BASE_LEVEL,
				}),
			),
			BASE_LEVEL,
		),
	});

/**
 * Adds the global flags to a tree of commands, the shape every program
 * has. Help lists the tree under Commands and the globals under Flags,
 * after the flags of the leaf it opened on. `declared` opts in to
 * `--json` and `--yes`; one not set true is not parsed and reads false.
 *
 * @public
 */
export function withGlobals<C extends Context>(
	tree: Parser<Mode, Command<C> | BuilderRequest, unknown>,
	declared?: DeclaredGlobals,
): Program<C> {
	return offeringFlags(
		merge(
			section(COMMANDS_SECTION, tree),
			section(FLAGS_SECTION, globalsOf(declared)),
		),
	);
}

/**
 * The declared globals' usage, and an argv reader that knows only their
 * options.
 */
export interface GlobalsReading extends Reading {
	readonly usage: Usage;
}

export const globalsReading = (
	declared?: DeclaredGlobals,
): GlobalsReading => {
	const { usage } = globalsOf(declared);
	const valued = valuedOptions(usage);
	return { usage, valued, read: argvReader(valued, declared) };
};
