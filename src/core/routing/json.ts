import { extractOptionNames } from '@optique/core/usage';

import type { Said } from '../spec.ts';
import {
	ALL_OPTION,
	flagged,
	JSON_OPTION,
	valuedOptions,
	VERSION_OPTION,
} from '../argv.ts';
import { membersOf } from '../tree/landing.ts';
import type { Landing } from '../tree/landing.ts';
import type { CommandParser, Context } from '../command.ts';

export const leafOf = <C extends Context>({
	command,
}: Landing<C>): CommandParser<C> | undefined =>
	command === undefined || membersOf(command) !== undefined
		? undefined
		: command;

interface JsonPhase<C extends Context> {
	readonly valued?: ReadonlySet<string>;
	readonly landed?: Landing<C>;
	readonly parsed?: boolean;
}

export const flagsJson = flagged([JSON_OPTION]);

export const flagsAll = flagged([ALL_OPTION]);

export const flagsVersion = flagged([VERSION_OPTION]);

const switchesJson = <C extends Context>(
	leaf: CommandParser<C> | undefined,
): boolean =>
	leaf !== undefined
	&& extractOptionNames(leaf.usage, true).has(JSON_OPTION)
	&& !valuedOptions(leaf.usage).has(JSON_OPTION);

/** The one reader of whether a run asks for JSON. */
export const asksJson = <C extends Context>(
	spec: Said<C>,
	argv: readonly string[],
	{ valued, landed, parsed }: JsonPhase<C> = {},
): boolean => {
	const declared = spec.globals?.json === true;
	if (declared && parsed !== undefined) return parsed;
	const leaf = landed === undefined ? undefined : leafOf(landed);
	return (declared || switchesJson(leaf)) && flagsJson(argv, valued);
};
