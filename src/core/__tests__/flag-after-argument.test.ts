import { describe, expect, test } from 'bun:test';

import { object } from '@optique/core/constructs';
import { optional } from '@optique/core/modifiers';
import { argument, flag, option } from '@optique/core/primitives';
import { string } from '@optique/core/valueparser';

import {
	hermetic,
	runCaptured,
	usageError,
} from '../../testing/index.ts';
import { commands } from '../program.ts';
import { config, nothing, session } from './fixture.ts';

const { leaf, program } = commands(config).over();

const opts = { load: hermetic(config) };

const tasks = program({
	name: 'tk',
	commands: [
		leaf({
			name: 'log',
			description: 'Log an entry of one kind.',
			args: object({
				kind: argument(string({ metavar: 'KIND' })),
				task: optional(option('--task', string({ metavar: 'TASK' }))),
				amend: optional(flag('--amend')),
			}),
			plan: nothing,
		}),
		leaf({
			name: 'land',
			description: 'Land it.',
			args: object({ force: optional(flag('--force')) }),
			plan: nothing,
		}),
	],
	session,
});

const unexpected = (token: string) =>
	`Unexpected option or argument: "${token}".`;

/**
 * The run a refusal of `token` under `words` prints, with its `Try:`
 * lines.
 */
const refused = (
	words: readonly string[],
	token: string,
	tries: readonly string[],
) =>
	usageError(
		tasks.run,
		words,
		unexpected(token),
		opts,
		tries.map(line => `Try: ${line}`),
	);

const run = (argv: readonly string[]) =>
	runCaptured(tasks.run, argv, opts);

describe('a mistyped flag after a leaf’s argument word', () => {
	test('is spelled from the leaf’s own flags, the argument kept before it, as one typed before the argument is', async () => {
		expect(await run(['log', '--tsk', 'T1', 'entry'])).toEqual(
			await refused(['log'], '--tsk', ['tk log --task T1 entry']),
		);
		expect(await run(['log', 'entry', '--tsk', 'T1'])).toEqual(
			await refused(['log'], '--tsk', ['tk log entry --task T1']),
		);
		expect(
			await run(['log', 'entry', '--task', 'T1', '--amnd']),
		).toEqual(
			await refused(['log'], '--amnd', [
				'tk log entry --task T1 --amend',
			]),
		);
	});

	test('is spelled from the globals too, and not at all where no flag is near', async () => {
		expect(await run(['log', 'entry', '--dry-rn'])).toEqual(
			await refused(['log'], '--dry-rn', ['tk log entry --dry-run']),
		);
		expect(await run(['log', 'entry', '--zzz'])).toEqual(
			await refused(['log'], '--zzz', []),
		);
	});

	test('is no flag past a --, and none is spelled for it', async () => {
		expect(await run(['log', 'entry', '--', '--tsk'])).toEqual(
			await refused(['log'], '--tsk', []),
		);
	});

	test('is spelled only where the line it gives would be read: none past a word more than the leaf takes, nor for a flag left without its value', async () => {
		expect(await run(['log', 'entry', 'stray', '--tsk', 'T1'])).toEqual(
			await refused(['log'], 'stray', []),
		);
		expect(await run(['log', 'entry', '--amnd', 'stray'])).toEqual(
			await refused(['log'], '--amnd', []),
		);
		expect(await run(['log', 'entry', '--tsk'])).toEqual(
			await refused(['log'], '--tsk', []),
		);
		expect(
			await run(['log', 'entry', '--tsk=T1', '--', 'stray']),
		).toEqual(await refused(['log'], '--tsk=T1', []));
		expect(await run(['log', 'entry', '--tsk=T1'])).toEqual(
			await refused(['log'], '--tsk=T1', ['tk log entry --task=T1']),
		);
	});

	test('is not looked for past a word a leaf that takes none was refused at', async () => {
		expect(await run(['land', 'now', '--forc'])).toEqual(
			await refused(['land'], 'now', []),
		);
	});
});
