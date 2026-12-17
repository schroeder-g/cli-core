#!/usr/bin/env -S bun --env-file=/dev/null
import { resolve } from 'node:path';

import { cli, isGlobal, runMain } from '@four7/cli-core';
import type { Types } from '@four7/cli-core';
import {
	argument,
	message,
	object,
	string,
} from '@four7/cli-core/args';
import { defineConfig, verbatim, z } from '@four7/cli-core/config';

const config = defineConfig({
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

/** A run's notes files, named from the directory it started in. */
class Notes {
	constructor(private readonly cwd: string) {}

	/** `file` from the run's directory; an absolute one as it is. */
	path(file: string): string {
		return resolve(this.cwd, file);
	}

	async read(file: string): Promise<string[]> {
		const kept = Bun.file(this.path(file));
		return (await kept.exists())
			? (await kept.text()).split('\n').filter(Boolean)
			: [];
	}

	async write(file: string, notes: readonly string[]): Promise<void> {
		await Bun.write(
			this.path(file),
			notes.map(note => `${note}\n`).join(''),
		);
	}
}

const kit = cli({
	config,
	records: ['notes'],
	state: run => new Notes(run.cwd),
	session: ({ config, run }) => ({
		context: base => ({
			...base,
			file: config().file,
			notes: run.state,
		}),
	}),
});

type T = Types<typeof kit>;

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
	plan: ({ text }, ctx) => ({
		steps: [
			{
				title: 'Append the note',
				cwd: ctx.root,
				argv: [
					'sh',
					'-c',
					'echo "$1" >> "$2"',
					'sh',
					text,
					ctx.notes.path(ctx.file),
				],
			},
		],
	}),
});

const list = leaf({
	name: 'list',
	description: 'List the notes.',
	effects: { reads: ['notes'] },
	plan: () => ({
		readOnly: true,
		describe: () => ['print the notes'],
		run: async ctx => {
			for (const note of await ctx.notes.read(ctx.file))
				ctx.stdout.write(`${note}\n`);
			return 0;
		},
	}),
});

const tick = async (ctx: T['Context']): Promise<number> => {
	const all = await ctx.notes.read(ctx.file);
	let done: ReadonlySet<string> = new Set();
	await present({
		io: ctx,
		refusal: 'nt notes needs a terminal.',
		view: 'checklistView',
		props: exit => ({
			title: 'nt',
			sub: 'tick what is done',
			items: all.map(name => ({ name })),
			initial: () => done,
			confirms: 'clears them',
			empty: 'no notes yet',
			onQuit: () => exit.done(undefined),
			onConfirm: ticked => {
				done = ticked;
				exit.done(undefined);
				return undefined;
			},
		}),
	});
	if (done.size > 0)
		await ctx.notes.write(
			ctx.file,
			all.filter(note => !done.has(note)),
		);
	return 0;
};

const nt = program({
	name: 'nt',
	version: () => ({ version: '1.0.0' }),
	commands: [
		group({
			name: 'notes',
			description: 'Keep notes.',
			commands: [add, list],
			screen: tick,
		}),
	],
	// `nt + 'buy milk'` is `nt notes add 'buy milk'`, past any globals.
	words: argv => {
		const at = argv.findIndex(
			(word, i) => !isGlobal(word) && argv[i - 1] !== '--config',
		);
		return argv[at] === '+'
			? argv.toSpliced(at, 1, 'notes', 'add')
			: argv;
	},
});

await runMain(nt.run);
