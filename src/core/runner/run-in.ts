import type { RunOptions } from '@optique/run';

import { place } from '../../builder/fields.ts';
import { helpAcross, helpPastOperands } from '../help/across.ts';
import {
	closedFor,
	helpPage,
	parsedBy,
	sharedOptions,
} from '../help/page.ts';
import { ended } from '../help/report.ts';
import { helped } from '../help/search.ts';
import { usageRefusals } from '../help/usage.ts';
import { reached } from '../help/words.ts';
import { asksJson } from '../routing/json.ts';
import { helpWords, opensBuilder } from '../routing/purpose.ts';
import { aloneOf, namesGroup, screenOf } from '../routing/screens.ts';
import { wordsRead } from '../routing/words-read.ts';
import { contexts } from './contexts.ts';
import { performed } from './perform.ts';
import { reentries } from './reentry.ts';
import type { Reentered, Rerun, Running } from './running.ts';
import { starting } from './start.ts';
import type { RunProgramOptions, FallbackNote } from '../spec.ts';
import { argvReader, levelFromArgv, valuedOptions } from '../argv.ts';
import type { ArgvReader } from '../argv.ts';
import { isTolerant } from '../tree/builders.ts';
import { commandAt } from '../tree/landing.ts';
import type { Landing } from '../tree/landing.ts';
import type { Context } from '../command.ts';
import { REFUSED } from '../exit.ts';
import { lineReader } from '../prompt.ts';
import { readOperands } from '../tree/scopes.ts';
import { readArgv, unquotedOf } from '../routing/routed.ts';
import type { ReadArgv } from '../routing/routed.ts';
import { tellWordsRead } from '../resolve.ts';
import { streamsContext } from '../terminal.ts';
import type { Loaded } from '../tree/whole.ts';
import { fallenBack } from '../routing/fallback.ts';
import type { FallbackRun } from '../routing/fallback.ts';

/** What a run hands on to each run it starts in its place. */
interface RunScope<C extends Context, T, S> {
	readonly running: Running<C, T, S>;
	readonly opts: RunProgramOptions<C, T, S>;
	readonly reentered: Reentered<C> | undefined;
	/** Filled by the fallback, read after the refusal the run ends on. */
	readonly notes: FallbackNote<unknown>[];
	readonly rerun: Rerun<C>;
}

/** A step's code, or `undefined` to leave the answer to the next step. */
type Step<C extends Context> = (
	argvRead: ReadArgv<C>,
) => Promise<number | undefined>;

async function firstAnswer<C extends Context>(
	argvRead: ReadArgv<C>,
	steps: readonly Step<C>[],
	last: (argvRead: ReadArgv<C>) => Promise<number>,
): Promise<number> {
	for (const step of steps) {
		const code = await step(argvRead);
		if (code !== undefined) return code;
	}
	return last(argvRead);
}

export async function runIn<C extends Context, T, S>(
	scope: RunScope<C, T, S>,
	argv: readonly string[],
): Promise<number> {
	const { running, opts, reentered, notes, rerun } = scope;
	const { spec, config, commands, load, run, onTerminal } = running;
	const { stdin, stdout, stderr, env, cwd } = run;
	const prompts = lineReader(stdin, stderr);
	// Read over the stand-in routes, which know none of their options,
	// for what logs before the parse.
	let typed: readonly string[] = unquotedOf(
		commands,
		running.globals.read,
		argv,
	);
	const started = await starting(spec, argv, run, reentered, typed);
	const { invocation, writers, logging } = started;
	const { out: writeOut, err: writeErr } = writers;

	const made = contexts(running, opts, reentered, {
		env,
		cwd,
		invocation,
		writers,
		prompts,
		level: logging.level,
	});
	const { loadConfig, session, contextOf, lexical, tolerate } = made;

	const options: RunOptions = {
		...sharedOptions(spec, running.globals),
		args: argv,
		// Optique reads NO_COLOR only for the process's own stdout.
		colors: opts.stdout ? writers.colour.out : undefined,
		stdout: writeOut,
		stderr: writeErr,
		contextOptions: { load: loadConfig },
	};

	// Globals alone off a terminal, or a group and nothing more: the
	// help goes to stderr, exit 2.
	const usage = (tree: Loaded<C>, path: readonly string[]) =>
		helpPage(options, tree, path, writeErr).then(() => REFUSED);

	// Optique would head an error with the root's full grammar, so the
	// error waits for its help page's own usage line.
	const { misused, unparsed, displaced, refusedUsage } = usageRefusals(
		running,
		argv,
		options,
		writers,
		() => json,
		() => lexical(typed),
	);

	// Help is judged by the tree the run parses, so a lazy group's own
	// option takes a help flag as its value.
	const parse = (
		tree: Loaded<C>,
		read: ArgvReader,
		opened: readonly string[],
		landed: Landing<C>,
	) =>
		parsedBy(
			tree.program,
			read.wantsHelp(argv)
				? options
				: {
						...options,
						contexts: [
							config.context,
							streamsContext({ stdin, stdout, stderr }),
							...(session.contexts ?? []),
						],
					},
			unparsed(tree, opened, landed),
		);

	const loadTree = (next: readonly string[], terminal = false) =>
		opts.program
			? Promise.resolve({ program: opts.program, commands })
			: load(next, terminal);

	// A thunk, since `typed` is reassigned once the tree loads.
	const { reenter, opening } = reentries({
		running,
		rerun,
		argv,
		started,
		options,
		loadTree,
		made,
		typed: () => typed,
	});

	let json = asksJson(spec, argv, { at: 'typed' });
	try {
		const loaded =
			reentered?.loaded ?? (await loadTree(argv, onTerminal));
		// The tree this run parses, its loaded groups' options included.
		const valued = valuedOptions(loaded.program.usage);
		const read = argvReader(valued, spec.globals);
		const program = closedFor(running, loaded.program, argv, read);
		const closed = { ...loaded, program };
		tellWordsRead(invocation, wordsRead(loaded.commands, valued));
		const reading = { read, valued };
		const argvRead = readArgv(loaded.commands, reading, argv);
		typed = argvRead.unquoted;
		await logging.at(levelFromArgv(typed));
		const fallen = await fellBack(running, argv, notes, {
			commands: loaded.commands,
			read,
			valued,
			onTerminal,
			context: () => lexical(typed),
		});
		if (fallen) return await runIn(scope, fallen);

		const landedIn = async (at: ReadArgv<C>) => {
			const landed = at.landing;
			json = asksJson(spec, argv, { at: 'landed', valued, landed });
			// Optique's page past an operand group would parse the operand.
			const placed =
				landed.operands.length > 0
					? undefined
					: await place(program, read.words(argv));
			const asked = helpWords(read, argv);
			const opened = reached(loaded.commands, asked, placed, landed);
			tolerate(isTolerant(commandAt(loaded.commands, opened)));
			const path = read.plainWords(argv);
			return firstAnswer(
				at,
				[
					// A verb in an operand's place is refused before the group's
					// screen opens, so the words read alike on and off a terminal.
					() => displaced(closed, opened, landed),
					async here => {
						const shown = onTerminal ? screenOf(here) : undefined;
						if (!shown) return;
						return opening(
							shown.screen,
							read,
							loaded.commands,
							shown.words,
						).catch(refusedUsage(closed, opened));
					},
					async here => {
						const alone = aloneOf(here);
						return alone ? runIn(scope, alone) : undefined;
					},
					// The operand a screen would refuse is refused off a terminal
					// too.
					async () =>
						namesGroup(loaded.commands, placed, path)
							? readOperands(loaded.commands, path).then(
									() => usage(closed, path),
									refusedUsage(closed, opened),
								)
							: undefined,
				],
				async here => {
					const value = await parse(closed, read, opened, landed);
					json = asksJson(spec, argv, {
						at: 'parsed',
						valued,
						landed,
						parsed: value.json,
					});
					await logging.at(value.level);
					if ('builder' in value)
						return reenter(loaded, read, here.landed.slice(1));
					return performed(value, contextOf(value), {
						write: writeOut,
						invocation,
					}).catch(refusedUsage(closed, opened));
				},
			);
		};

		return await firstAnswer(
			argvRead,
			[
				here => helped(running, here, writers),
				async () => {
					if (!read.bare(argv)) return;
					if (!opensBuilder(read, argv, onTerminal))
						return usage(closed, []);
					return spec.screen
						? opening(spec.screen, read)
						: reenter(loaded, read, []);
				},
				async here => {
					const helping = helpPastOperands(here);
					return helping
						? helpAcross(options, closed, helping, {
								...writers,
								misused,
								globals: spec.globals,
							})
						: undefined;
				},
			],
			landedIn,
		);
	} catch (error) {
		return ended(error, { spec, run, json, write: writers });
	} finally {
		prompts.close();
	}
}

/**
 * The argv the fallback runs instead, if any; a note it leaves for the
 * refusal goes to `notes`.
 */
async function fellBack<C extends Context, T, S>(
	{ spec, builderLeaf, run }: Running<C, T, S>,
	argv: readonly string[],
	notes: FallbackNote<unknown>[],
	fallbackRun: Omit<
		FallbackRun<C, S>,
		'globals' | 'builderLeaf' | 'run'
	>,
): Promise<string[] | undefined> {
	if (!spec.fallback) return undefined;
	const fell = await fallenBack(
		spec.fallback,
		{ ...fallbackRun, globals: spec.globals, builderLeaf, run },
		argv,
	);
	if (fell && 'note' in fell) notes.push(fell.note);
	return fell && 'argv' in fell ? fell.argv : undefined;
}
