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
import { reading } from '../resolve.ts';
import { interactive, streamsContext } from '../terminal.ts';
import type { Loaded } from '../tree/whole.ts';
import { fallenBack } from '../routing/fallback.ts';
import type { FallbackRun } from '../routing/fallback.ts';

/** What one run of an argv carries into each run of another it starts. */
interface RunScope<C extends Context, T, S> {
	readonly running: Running<C, T, S>;
	readonly opts: RunProgramOptions<C, T, S>;
	readonly reentered: Reentered<C> | undefined;
	/** What the run's fallback noted, for the refusal it ends on. */
	readonly notes: FallbackNote<unknown>[];
	readonly rerun: Rerun<C>;
}

/**
 * One of a run's answers, in turn: its code, or none where the next
 * step decides.
 */
type Step<C extends Context> = (
	read: ReadArgv<C>,
) => Promise<number | undefined>;

/** The first of `steps` to answer `read`, else what `last` answers. */
async function firstAnswer<C extends Context>(
	read: ReadArgv<C>,
	steps: readonly Step<C>[],
	last: (read: ReadArgv<C>) => Promise<number>,
): Promise<number> {
	for (const step of steps) {
		const code = await step(read);
		if (code !== undefined) return code;
	}
	return last(read);
}

export async function runIn<C extends Context, T, S>(
	scope: RunScope<C, T, S>,
	argv: readonly string[],
): Promise<number> {
	const { running, opts, reentered, notes, rerun } = scope;
	const { spec, config, commands, load, run } = running;
	const { stdin, stdout, stderr, env, cwd } = run;
	const onTerminal = interactive({ stdin, stdout, stderr }, 'screen');
	const prompts = lineReader(stdin, stderr);
	// The lexical level serves what is logged before the parse. Ahead of
	// the load each route is a stand-in, which knows its operand and none
	// of its options; `typed` is read again over the tree loaded.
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
		colors: opts.stdout === undefined ? undefined : writers.colour.out,
		stdout: writeOut,
		stderr: writeErr,
		contextOptions: { load: loadConfig },
	};

	// Globals alone off a terminal, or a group and nothing more: the
	// help goes to stderr, exit 2.
	const usage = (tree: Loaded<C>, path: readonly string[]) =>
		helpPage(options, tree, path, writeErr).then(() => REFUSED);

	// The usage above an error is the one its help page opens with: the
	// root's synopsis, or the opened command's own grammar. Optique would
	// put the root's full grammar there, so the error is held until the
	// usage is out.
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

	const tree = (next: readonly string[], terminal = false) =>
		opts.program === undefined
			? load(next, terminal)
			: Promise.resolve({ program: opts.program, commands });

	// `typed` is read at each call, since `runIn` reassigns it once the
	// tree loads.
	const { reenter, opening } = reentries({
		running,
		rerun,
		argv,
		started,
		options,
		tree,
		made,
		typed: () => typed,
	});

	let json = asksJson(spec, argv, { at: 'typed' });
	try {
		const loaded = reentered?.loaded ?? (await tree(argv, onTerminal));
		// The tree this run parses, its loaded groups' options included.
		const valued = valuedOptions(loaded.program.usage);
		const read = argvReader(valued, spec.globals);
		const program = closedFor(running, loaded.program, argv, read);
		const closed = { ...loaded, program };
		reading(invocation, wordsRead(loaded.commands, valued));
		const reader = { read, valued };
		const argvRead = readArgv(loaded.commands, reader, argv);
		// A `--` that quotes an operand ends no options: the globals typed
		// past it are the run's, as its parse would read them.
		typed = argvRead.unquoted;
		await logging.at(levelFromArgv(typed));
		const fallen = await fellBack(running, argv, notes, {
			commands: loaded.commands,
			read,
			valued,
			onTerminal,
			context: () => lexical(typed),
		});
		if (fallen !== undefined) return await runIn(scope, fallen);

		// Past help, a bare argv and help past an operand, the run reads
		// where its words land, then answers the first step that takes them.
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
						if (shown === undefined) return;
						return opening(
							shown.screen,
							read,
							loaded.commands,
							shown.words,
						).catch(refusedUsage(closed, opened));
					},
					async here => {
						const alone = aloneOf(here);
						return alone === undefined
							? undefined
							: runIn(scope, alone);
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
					// The words past the leaf, each `--` that quotes an operand
					// kept.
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
					return spec.screen === undefined
						? reenter(loaded, read, [])
						: opening(spec.screen, read);
				},
				async here => {
					const helping = helpPastOperands(here);
					return helping === undefined
						? undefined
						: helpAcross(options, closed, helping, {
								...writers,
								misused,
								globals: spec.globals,
							});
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
 * Where the run's fallback takes `argv`: the argv it runs instead, or
 * none, a note for its refusal left in `notes`.
 */
async function fellBack<C extends Context, T, S>(
	{ spec, builderLeaf, run }: Running<C, T, S>,
	argv: readonly string[],
	notes: FallbackNote<unknown>[],
	reading: Omit<FallbackRun<C, S>, 'globals' | 'builderLeaf' | 'run'>,
): Promise<string[] | undefined> {
	if (spec.fallback === undefined) return undefined;
	const fell = await fallenBack(
		spec.fallback,
		{ ...reading, globals: spec.globals, builderLeaf, run },
		argv,
	);
	if (fell !== undefined && 'note' in fell) notes.push(fell.note);
	return fell !== undefined && 'argv' in fell ? fell.argv : undefined;
}
