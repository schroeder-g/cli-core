#!/usr/bin/env bun
import { relative, resolve } from 'node:path';

import { object } from '@optique/core/constructs';
import { message } from '@optique/core/message';
import { withDefault } from '@optique/core/modifiers';
import { argument, command, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';
import { runAsync } from '@optique/run';

import { Refusal } from '../core/errors.ts';
import { writeRoutes } from './index.ts';

const ROUTES = command(
	'routes',
	object({
		check: option('--check', {
			description: message`Fail on a stale file rather than write it.`,
		}),
		exported: withDefault(
			option('--export', string({ metavar: 'NAME' }), {
				description: message`The export that holds the commands.`,
			}),
			'COMMANDS',
		),
		entry: argument(string({ metavar: 'ENTRY' }), {
			description: message`The module that exports the commands.`,
		}),
	}),
	{
		description: message`Write routes.gen.ts beside ENTRY, the routes of the commands it exports.`,
	},
);

/** The code `onExit` was handed, thrown to end the parse. */
class Exit {
	constructor(readonly code: number) {}
}

const plural = (count: number, noun: string) =>
	`${count} ${noun}${count === 1 ? '' : 's'}`;

/** `cli-core routes`, over `args`, writing each line to `out` or `err`. */
export async function main(
	args: readonly string[],
	out: (line: string) => void,
	err: (line: string) => void,
): Promise<number> {
	let parsed;
	try {
		parsed = await runAsync(ROUTES, {
			programName: 'cli-core',
			args,
			help: 'option',
			errorExitCode: 2,
			colors: false,
			stdout: out,
			stderr: err,
			onExit: code => {
				throw new Exit(code);
			},
		});
	} catch (error) {
		if (error instanceof Exit) return error.code;
		throw error;
	}
	const { check, exported, entry } = parsed;
	try {
		const { routes, outcome, difference } = await writeRoutes({
			entry: resolve(entry),
			export: exported,
			check,
		});
		const file = relative(process.cwd(), routes.file);
		if (difference !== undefined && outcome === 'stale') {
			err(
				`${file} is stale at line ${difference.line}: run cli-core routes ${entry}`,
			);
			err(`- ${difference.old}`);
			err(`+ ${difference.new}`);
			return 1;
		}
		if (check) return 0;
		for (const note of routes.notes) err(note);
		out(
			`${file}: ${outcome} (${plural(routes.commands, 'command')}, ${plural(routes.groups, 'group')})`,
		);
		return 0;
	} catch (error) {
		if (!(error instanceof Refusal)) throw error;
		err(`error: ${error.message}`);
		return error.exitCode;
	}
}

if (import.meta.main)
	process.exitCode = await main(
		process.argv.slice(2),
		line => {
			process.stdout.write(`${line}\n`);
		},
		line => {
			process.stderr.write(`${line}\n`);
		},
	);
