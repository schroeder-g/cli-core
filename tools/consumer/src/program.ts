import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { cli } from '@four7/cli-core';
import type { Types } from '@four7/cli-core';
import {
	argument,
	message,
	object,
	string,
} from '@four7/cli-core/args';
import { defineConfig, verbatim, z } from '@four7/cli-core/config';
import type { Exit } from '@four7/cli-core/screen';

/** The records the program's leaves read and write. */
const RECORDS = ['notes', 'remote'] as const;

export const config = defineConfig({
	name: 'nt',
	envPrefix: 'NT_',
	schema: z
		.strictObject({ file: z.string().default('notes.txt') })
		.prefault({}),
	variables: {
		FILE: {
			path: ['file'],
			read: verbatim,
			description: 'The file the notes are kept in.',
		},
	},
});

const kit = cli({
	config,
	views: {
		notes: () => import('./View.tsx').then(module => module.View),
	},
	records: RECORDS,
	session: ({ config, run }) => ({
		context: base => ({
			...base,
			root: run.cwd,
			file: config().file,
		}),
	}),
});

/** The context the program's leaves plan over. */
export type NotesContext = Types<typeof kit>['Context'];

const { leaf, group, program, present } = kit;

const add = leaf({
	name: 'add',
	description: 'Add a note.',
	args: object({
		text: argument(string({ metavar: 'TEXT' }), {
			description: message`The note.`,
		}),
	}),
	effects: { writes: [{ record: 'notes', mode: 'appends' }] },
	plan: ({ text }, ctx) =>
		Promise.resolve({
			steps: [
				{
					title: 'Append the note',
					cwd: ctx.root,
					argv: ['sh', '-c', 'echo "$1" >> "$2"', 'sh', text, ctx.file],
				},
			],
		}),
});

const list = leaf({
	name: 'list',
	description: 'List the notes.',
	effects: { reads: ['notes'] },
	plan: () =>
		Promise.resolve({
			readOnly: true,
			describe: () => ['print the notes'],
			run: async (ctx: NotesContext) => {
				ctx.stdout.write(
					await readFile(join(ctx.root, ctx.file), 'utf8'),
				);
				return 0;
			},
		}),
});

export const nt = program({
	name: 'nt',
	version: () => ({ version: '1.0.0' }),
	commands: [
		group({
			name: 'notes',
			description: 'Keep notes.',
			commands: [add, list],
			screen: async ctx => {
				await present({
					io: ctx,
					refusal: 'nt notes needs a terminal.',
					view: 'notes',
					props: (exit: Exit<void>) => ({ onDone: () => exit.done() }),
				});
				return 0;
			},
		}),
		{
			name: 'sync',
			description: 'Sync the notes.',
			group: {
				whole: () =>
					Promise.resolve(
						group({
							name: 'sync',
							description: 'Sync the notes.',
							commands: [
								leaf({
									name: 'push',
									description: 'Push them.',
									effects: {
										reads: ['notes'],
										writes: [{ record: 'remote', mode: 'replaces' }],
									},
									plan: () =>
										Promise.resolve({
											steps: [
												{ title: 'Push', cwd: '.', argv: ['true'] },
											],
										}),
								}),
								leaf({
									name: 'pull',
									description: 'Pull them.',
									effects: {
										reads: ['remote'],
										writes: [{ record: 'notes', mode: 'replaces' }],
									},
									plan: () => Promise.resolve({ steps: [] }),
								}),
							],
						}),
					),
				members: [
					{ name: 'push', description: 'Push them.' },
					{ name: 'pull', description: 'Pull them.' },
				],
			},
		},
	],
});
