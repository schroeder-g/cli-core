# @four7/cli-core

A core for command-line programs that run under Bun. A command plans before it runs: its planner answers a list of steps, which `--dry-run` prints and a run executes, or an action that does the work itself. The program runner gives every program the same globals, help, usage errors, shell completion, commands loaded only when a run names them, full-screen Ink views and an interactive builder that fills in a command field by field.

It is the core of `f7`, the operator CLI of the four-seven monorepo, and it imports nothing of it.

## Install

```sh
bun add @four7/cli-core ink react
```

[Ink](https://github.com/vadimdemedes/ink) and React draw the screens. They are peer dependencies because a program's own components and Ink's hooks must share one React: a copy bundled with the package would be a second React, which breaks hooks at runtime while every type check passes. [Optique](https://optique.dev), which parses the command line, and [zod](https://zod.dev), which validates the config, come with the package, at the versions it is typed against; a program imports them from `/args` and `/config`. The package runs under Bun only: it reads TOML and spawns processes through Bun's APIs, and `/testing` is written for `bun test`.

## A program

```ts
#!/usr/bin/env -S bun --env-file=/dev/null
import { commands, runMain } from '@four7/cli-core';
import type { Context } from '@four7/cli-core';
import { argument, object, string } from '@four7/cli-core/args';
import { defineConfig, verbatim, z } from '@four7/cli-core/config';

interface NotesContext extends Context {
	readonly file: string;
}

const config = defineConfig({
	name: 'nt',
	envPrefix: 'NT_',
	schema: z
		.strictObject({ file: z.string().default('notes.txt') })
		.prefault({}),
	variables: { FILE: { path: ['file'], read: verbatim } },
});

const { leaf, group, program, present } =
	commands(config).over<NotesContext>();

const notes = async ({ file }: NotesContext): Promise<string[]> =>
	(await Bun.file(file).exists())
		? (await Bun.file(file).text()).split('\n').filter(Boolean)
		: [];

const add = leaf({
	name: 'add',
	description: 'Add a note.',
	args: object({ text: argument(string({ metavar: 'TEXT' })) }),
	plan: ({ text }, ctx) => ({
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
	plan: () => ({
		readOnly: true,
		describe: () => ['print the notes'],
		run: async ctx => {
			for (const note of await notes(ctx))
				ctx.stdout.write(`${note}\n`);
			return 0;
		},
	}),
});

const tick = async (ctx: NotesContext): Promise<number> => {
	const all = await notes(ctx);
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
		await Bun.write(
			ctx.file,
			all
				.filter(note => !done.has(note))
				.map(note => `${note}\n`)
				.join(''),
		);
	return 0;
};

const nt = program({
	name: 'nt',
	commands: [
		group({
			name: 'notes',
			description: 'Keep notes.',
			commands: [add, list],
			screen: tick,
		}),
	],
	session: run => ({
		context: base => ({ ...base, file: run.config().file }),
	}),
});

await runMain(nt.run);
```

`commands(config)` takes the program's config, so its type is inferred, and `over` names the context its planners get, once. A leaf is one object: its name and description as help shows them, an optional `footer` closing its help page above the program's, prose or an array of lines kept as they are laid out, the parser of what it takes (`args`, nothing when left out) and its planner, which answers a plan of steps or an action, as it is or as a promise. A leaf marked `tolerant`, a program's `doctor` say, runs past a root that cannot be found, over the working directory, and past a config file that fails, over the variables or, where they fail too, the defaults, and reads the refusals it went past as `ctx.tolerated`. A group holds one command or more, a plain array of them, and throws as it is built when it holds none. It takes a `footer` the same way, and `aliases`, other words that name it: each parses and runs as the group's name does, and neither completion nor help offers it. An operand group (`operandGroup`, an `OperandGroupSpec`) is a group that reads one optional operand between its name and its verbs, `nt book work add` say, as its `operand` (`OperandSpec`: a metavar, an Optique value parser, a description and, optionally, the `Resolver` that supplies the word left out) gives it; a word naming a verb is the verb, so a `--` quotes the one word after it as the operand, `nt book -- add add`, and the globals may sit on either side of it. Its verbs plan and run over the context its `over` builds from the run's and the `Operand` typed, `{ word, value }`, both absent when none was and no `resolve` supplied one: a resolver is asked before a verb plans, its word parsed by the value, a word it refuses being a usage error, and spliced into `ctx.invocation` after the group's name, behind a `--` where it starts with `-`; an operand group may hold another, whose value may derive from this one's, and a TAB completes it from the operand typed before it. Its `alone` names the verb a run of its name and a typed operand and nothing more runs where no screen opens, off a terminal or under `--dry-run`: `nt book alpha` runs `nt book alpha show`; with no operand typed the group is listed, as any group named alone is. Its operand's `spareFor` names the verbs that run without it, a group's among them: none resolves it, its screen included, the builder asks none of them for it, and `asks` counts it for none; each must name one of the group's commands, or the group throws as it is built. A program's `fallback` (`Fallback`) routes a root word that names no root command to one operand group: its `lookup(word, ctx, site)` answers the words the word stands for after the group's name, `{ words: ['alpha', 'page', 'p2'] }`, so `nt alpha@p2 add` runs `nt book alpha page p2 add`, the first behind a `--` where it names a verb or starts with `-`, `{ none: true }`, which keeps the root's refusal, or `{ unread }`, why it was not looked up (`Looked`). The `OperandSite` says where the word stands: the word after it, the run's `purpose` (a run, `help`, the builder's `i` or a completion) and whether it is on a terminal; the context is the one a screen gets, over the config the run's `--config` names, and a `Refusal` it throws, or the lookup throws, ends the run as the long form's would. No root command's name or alias, reserved word, builder leaf, `--` or option-like word is looked up, nor a verb of the group by its name, though by an alias it is. A completion past such a word asks `complete(word, around)` instead, within the request's surroundings and budget, and completes as the long form would. Where the run then ends on exit 2, the program's `explain(note, io)` writes one line to stderr after it, from a `FallbackNote`: `unread`, a word not looked up, with the lookup's reason or the context's refusal, the long form that reads the word and the purpose, or `option`, an option-like word opening the run past the globals, with the long form that quotes it, `book -- -x`. A fallback naming none of the program's operand groups throws as the program is defined. A TAB at an operand group offers its verbs and what its operand's value suggests, its verbs alone past an operand, and its operand's suggestions alone past a `--`. Help lists a group's operand before `COMMAND`, and keeps each operand an ancestor group reads after that group's name, `nt book [BOOK] page [flags] [PAGE] COMMAND [ARG...]`, on a page and above a usage error, and lists an operand under `Operand:` on its own group's page alone, never among the commands or on a page past its verbs; under `-h`, `--help` or `help`, which a `--` quoting an operand does not end, no operand's word is parsed, and a word that names nothing past an operand is refused under the usage at the last place it reached, exit 2. `program` takes the rest of the spec, and `session` builds each run's context over the config it loaded. A spec's `globals` opts into `--json` and `--yes`, listed and parsed with the other globals: a command reads them as `ctx.json` and `ctx.yes`, false where the program declares neither, and `confirmed` takes the run's `--yes` as its answer. Every context writes a line to the run's stdout with `ctx.out` and to its stderr with `ctx.err`, and `ctx.colour` says whether each of the two takes colour: a terminal, with `NO_COLOR` unset or empty in the run's environment. The writers are the streams the run was given, so a context copied over other streams keeps writing to the run's. A command declines by throwing a `Refusal`, which may carry lines of `detail` under its reason and its own exit `code`, `REFUSED` (2) by default: the run writes `error: <reason>` and the detail, indented, to stderr, in the style a spec's `refusal` gives it, and under `--json` also one JSON document to stdout, `{"error": …, "detail": […]}`, as it does for a usage error. A command that refuses a combination of arguments the parser cannot express throws a `UsageError`, a refusal written as Optique writes a parse error, not in the spec's style: the usage atop the leaf's help page, then `Error: <reason>` and its detail, exit 2, and the same JSON under `--json`. Every help page closes on the program's exit codes, cli-core's own (`EXIT_CODES`) unless the spec declares its `exits`.

`runMain` hands the program the arguments after the script's and the process's start (`MainRun`'s `startedAt`, `performance.timeOrigin`), which `nt.run` takes as the run's `startedAt`, so a completion request's budget counts the program's load too, and makes the code it answers the process's, through `process.exitCode`, so what the program wrote drains before the process exits. A reader that closes early, `nt notes list | head -1`, ends the process quietly with 0. A completion request ends the process once what it wrote has drained, so a source that ignored its signal, a fetch still waiting on a server, cannot hold the shell past the answer. The shebang's `--env-file=/dev/null` keeps Bun from loading the working directory's `.env` into the program, which every child it spawns would inherit.

`nt completion zsh …`, the request a shell sends on TAB, answers within one budget, 130 ms from the request's start unless the spec's `completion.budget` says otherwise, and the start is the run's own unless the run's `startedAt` option names an earlier one, a launcher's say. Every suggester of the request shares its `Surroundings`: the run's `env` and `cwd`, never the process's, the request's `deadline`, a `signal` that aborts at it, and `shared(start)`, which starts `start` once however many suggesters ask, and rejects at the deadline; the spec's `completion.warm` starts such work as the request begins, before any route loads. A suggester still pending at the deadline offers nothing, what the root offered by then is kept, and none is asked once the deadline has passed. In any other run, the builder's, each suggester's call has surroundings of its own, its deadline the budget from the call.

A program's commands, and a group's, may be routes (`Route`), each a command as help and completion show it, its name, description and aliases, with `load`, which imports the command alone, or `group` (`RouteGroup`), a group's operand and footer, `whole`, which imports the group itself, an operand group's `scope`, which imports its operand and `over` alone (`OperandScope`), and its `members`, routes in turn, a member with no `load` loading with its group's `whole`. Only the command a run's words name loads, and every other is a stand-in built from its route: a TAB at a group completes from its route and loads nothing, a run of one leaf loads that leaf alone, and a run that stops at a group loads its `whole`, for its screen or its usage. Help on a group loads nothing, an operand group loads its `scope` for a run or a TAB past its name, its `whole` where it has none, since its operand and its `over` live there, and the builder at a group, `nt i notes`, loads every command under it. A route that loads nothing throws as the program or its group is built. `manifestAt(routes, path)` answers the `GroupManifest` of the group a path names, its commands, aliases, operand and nested groups, for a screen that lists a group's commands without loading them, and a program's `tree(argv)` is the tree a run of `argv` parses, every command under it loaded for `i`.

The routes are generated: `routesOf` from `/routes` imports the entry's commands and every module under its directory but tests and `routes.gen.ts`, finds each command by the one export that holds it, and answers the text of `routes.gen.ts`, a route per command in the commands' order, its description, aliases, footer and operand read from the command itself, its loader importing it from that export, and an operand group's `scope` from the one export holding its operand and `over`, an object the group spreads in. A command two modules export, a group or a top-level command no module exports, and a hand-written route that loads another command or describes it otherwise are refused; a command under a group that no module exports loads with its group, and is noted, as is an operand group no export scopes. `writeRoutes` writes the file beside the entry unless it holds the routes already, and the package's bin runs it: `cli-core routes [--check] [--export NAME] ENTRY` writes `routes.gen.ts` beside `ENTRY` and says whether it changed, while `--check` writes nothing, passes in silence on a fresh file and exits 1 on a stale one, showing the first line that differs.

`nt notes add 'a note'` runs the step, `nt --dry-run notes add 'a note'` prints it, and `nt i notes` builds the command interactively. The builder opens past an operand too, `nt i book alpha page`: each operand on the way is a field in its slot, after its group's name, those typed filled in and the rest asked before the leaf's own fields, and the line it assembles puts each back there, behind a `--` where it starts with `-` or names one of its group's verbs. Under `--dry-run` an action prints its `describe()` instead of running, unless it is `readOnly`, as `list` is, which writes nothing and runs as ever, or declares `dryRun: 'self'` and answers its own preview from `ctx.dryRun`; either of those two needs no `describe`, which every other action must have. `nt notes` alone on a terminal opens the group's `screen`, the notes as a checklist, cli-core's `ChecklistView`; Enter clears the ticked ones. A group's screen opens when its words are the whole command line, at any depth and past any operand, and not under `--dry-run` or a help request, which list the group instead; an operand group's own `screen` opens at its name, its operand or none after it. A screen past an operand group gets the context each operand group on its words gives with `over`, in turn, from the operand typed, parsed as a verb's run parses it, or the word its `resolve` supplies when it is left out, and a typed word the operand's value refuses is a usage error. A spec's own `screen` is the root's: it opens in place of the builder for globals alone on a terminal. Every screen gets, beside the run's context, the program it runs in (`RunningProgram`), whose every path may carry operand words: `at` is the words that opened the screen, the globals left out, `argv(words)` the words after the run's globals, a `--` quoting an operand being none, `run(argv)` runs another command in the same session under those globals and answers its exit code, `builder(path)` opens the builder at a group and runs what it assembles, `builds(path)` and `asks(path)` say whether the command at a path is built, a group by every command under it, and whether a leaf takes a field the builder would ask for, and `help(path)` and `usage(path)` write a help page or its usage to stderr; each loads the routes its path needs. `present` draws a view by its name, here cli-core's `checklistView`, loading it only when the screen opens, and checks `props`, built over the `exit` the view ends through, against that view's component. A program registers its own views beside its config, `commands(config, { views: { notes: () => import('./Notes.tsx').then(module => module.Notes) } })`, and presents them by name the same way; `presentView` from `/screen` draws a view handed to it as such a closure, for code outside a program. The config is read from the file `--config` names, else the one `NT_CONFIG` names, else `$XDG_CONFIG_HOME/nt/config.toml` (or `~/.config/nt/config.toml`), and `NT_FILE` overrides its `file`.

## Entry points

| Import | Holds |
|--------|-------|
| `@four7/cli-core` | The command model (`commands(config, { views }).over<C>()`, its `leaf`, `group`, `operandGroup`, a group reading an `Operand` before its verbs, `program`, a root word naming no command routed to one through its `Fallback`, `Looked`, `OperandSite` and `FallbackNote` and `present`, which draws a view of cli-core's or the program's by its name, plans, actions, and the screens a group or the root opens over the program they run in, `RunningProgram`; a `Route`, a command loaded only when a run names it, among a program's or a group's commands (`Member`), an operand group's `OperandScope`, and `manifestAt`, a route group's `GroupManifest`), the walk of a program's commands (`membersOf`, a group's commands, an operand group's verbs among them, `commandAt`, the command at a path, through any operand on it, `isBuilt`, whether a leaf has a planner other than `notBuilt`, or a group a leaf that has, and `landing`, a `Landing`: where words land, the command, its path of names alone, each operand group's `LandedOperand` on the way, typed, quoted by a `--` or left out, and where among the words it stands or would, after its group's name, and how many words were read), the program's entry (`runMain`, and `MainRun`, what it hands the program beside its arguments), words a run supplies for what was left out: a `Resolver`, asked what it fills (`Wanted`), answers a `Resolution` or cancels the run, which exits 0 and prints nothing, a word left out holds a `Pending` until the run resolves it, before its leaf plans, so the planner gets the value `Settled`, and each context's `ctx.invocation` (`Invocation`) is the program's name and the run's words with each resolved word spliced in; a run a `Resolution` that `completes` spliced into, a pick, or one a screen starts with `run`, writes its completed line to stderr once, `→ <name> <words>` unless the spec's `completed` writes another, before the planner runs, a screen or the builder opens, or the run writes a line, a refusal or help among them, and never for a run cancelled; the words the builder assembled write none, what a suggester runs in (`Surroundings`) and how a completion request runs (`CompletionSpec`), confirmation and the rule for when a run may ask or draw (`interactive`), errors, exit codes and logging; what an argv holds at the root, `isGlobal` for an option every command takes, the globals a program declares among them when it is given them, `RESERVED_WORDS` for the commands cli-core adds (`help`, `completion`), `BUILDER`, the builder leaf's name unless a spec names another, and an argv reader's `landed`, the words `landing` walks, each `--` kept with the word it quotes; the help a group shows, for a command a program builds with Optique's `command` itself: `synopsis`, its usage folded into `COMMAND [ARG...]`, and `section`, which lists a parser's entries under `COMMANDS_SECTION` or `FLAGS_SECTION`; all of stdin as one text (`stdinText`), the process's own through Bun's reader, which a stdin redirected from a file reaches, and the same text for the first reader of a stdin alone (`stdinOnce`), a second refused by the name it gives; the dependency graph (`dependencyGraph`) and the checklist rules that close over it; a directory of named files (`namedFiles`) |
| `/args` | The parser vocabulary: Optique's constructs, modifiers, primitives, value parsers and message helpers, its dependencies (`dependency` and the values derived from what another option parsed), `parse`, `suggest` and `getDocPage`, and the types a custom value parser is written in; cli-core's option parsers (`names`, `nameList`, `timestamp`), whose names are read in the run's surroundings once per run, the names answered asynchronously, each bare or an `Offer` with its description, read once per completion request, by its deadline and their own, and offered as `offering` offers them (`nameListAsync`), or in the scope of a value parsed before them (`scopedNameList`), the text options (`textOption`, `optionalTextOption`), whose value reads the text when the leaf awaits it with the run's context: inline, from stdin for `-`, or, left out on a terminal, written in `$VISUAL`, `$EDITOR` or `vi`, and refused off one, as the option's `absent` asks: at the parse, by the run's own streams (`'editor'`, the default), once read (`'when-read'`), or never written, the flag required (`'required'`); it tells by its `given` whether the flag was on the line; and `textArgument`, the same text as a positional, one word or the rest of the words, the selections over what they parsed (`selectNamed`, `selectOne`), `offering(source)`, a value parser's `suggest` over a source (`OfferSource`) that answers words, bare or as an `Offer` with its description, asked in the run's surroundings with the word typed so far (`OfferRequest`) and bounded by their deadline, which offers nothing from a source that throws or is late, only one printable word of at most 200 code points, at most 200 of them, and each description escaped onto one line and cut at 200 code points, and `choiceWord(source)`, a value parser of any one word that completes what its source offers, `resolvedArgument(parser, options)`, a positional that, left out, asks its `resolver` for the word before the leaf plans, parses it through `parser`, a word it refuses being a usage error, and splices it after every other word, after a `--` where it starts with `-`, so it is its leaf's last positional, help showing `[METAVAR]` and what `shownAs` says (`ResolvedArgumentOptions`), `pickedArgument(source, options)`, such a positional over `choiceWord(source)` whose resolver is a `picker` over the same source (`PickedArgumentOptions`, the picker's spec but its choices), so TAB and the pick read one source, the pick asking it with no deadline and a signal that aborts once the pick ends, help showing `[picked, on a terminal]`, and `copyOf`, a parser copied by its property descriptors, which keep the metadata Optique holds out of a spread's reach, and `overriding`, such a copy with a program's own members laid over it |
| `/config` | `defineConfig`: a TOML file, the one `--config` or `<PREFIX>CONFIG` names or else one under the config home, overlaid by a prefix's variables, validated by a schema written with `z`, zod as the package re-exports it; its `fileOf`, the file a load reads, and `loadVariables`, the variables over the defaults with no file read; `xdgHome`, the XDG base directories |
| `/process` | The plan runner, spawning, `capture` and `captureOrFail`, each bounded by a timeout when given one, signals, ports and health checks; supervising processes in the foreground or detached into a record file, stopping a process group, knowing a pid by its start time, waiting until a child listens, gating a start on its needs; run logs and `LogFollower`, which follows several as one stream; finding a program on PATH and named checks run at once and reported in order (`runChecks`), a check that throws failing with its message and the `fix` it declares, or handed on in order for a program's own report (`checkOutcomes`); the action that runs a chosen plan (`chosenPlan`); opening a url and copying to the clipboard |
| `/screen` | The Ink screen host: `presentView`, which draws a view loaded when its screen opens, and cli-core's own views ready to present, `checklistView` (`ChecklistView`), `logViewer` (`LogViewer`) and `pickView` (`PickView`); `picker`, a `Resolver` that picks one of a `PickerSpec`'s words on the pick view, drawn on stderr and titled with the program and the run's words so far, a pick completing the run and esc cancelling it, and that refuses `which <noun>: ` and the words off a terminal, or `which <noun>: none` with none to pick; the types a program's views are registered in (`LazyView`, `Views`); `assertTerminal`, which refuses a run `interactive` judges off a terminal, and `awaitKey` |
| `/ui` | The component library: atoms, molecules, hooks, glyphs and hints, the atoms of a screen's lines, `Title`, `Hints` and `Notice`, cut at the terminal's edge with `…` rather than wrapped, among them `Link`, `Columns`, `hintLine` and `hintWidth`, the text and the width of the hint line `Hints` draws, the checklist screen (`ChecklistView`), `LOG_RULES`, `logRules`, which makes a program's own run marker stand out, and `LogViewer`, and the pick screen, `PickView` (`PickViewProps`), which picks one of its `PickRow`s, each a word and the cells it shows in aligned columns under an optional header: every printable key types into the query, which `keptBy` judges into the words it keeps (`Kept`), the rows whose word or a cell holds it by default, ↑↓ move, enter picks, waiting for an answer not yet in, esc cancels, a `Kept` of null words keeps the rows shown and says its notice, as a `keptBy` that throws says what it threw, and the title, the cells and the query show their hidden characters written out; `pressesOf`, which splits a run of keys sent in one write, which Ink hands `useInput` as one event, into the keys pressed, as every screen of cli-core reads them; the key table: `keyPressesOf`, each key of an event as a `KeyPress`, one of `KEY_NAMES` or one character typed, `Binding`, one row of a `KeyTable` that names its keys, what it does on the hint line and in the ? list and acts on the screen's state, answering the next state, `STOP` to leave the rest of a burst unread or `WAIT` to hold it until the next render, `dispatchKeys`, which reduces a burst through a table, `useKeyed`, a screen's state driven by its table, `hintsOf` and `helpOf`, the hint line and the ? list of a table, `hintsWithin`, the hint line that fits a width, kept keys first and the rest by rank, and `listsKeys`, ? as a table row toggling `useHelp`'s list, which `toggle()` opens or closes and `isOpen()` reads ahead of a render; `useScreen`, a list screen's cursor and quit keys on that table, whose `onKey` may answer `STOP`; the screen kit: `Pointer`, a cursor over keyed rows that follows its row by key as the rows reorder or filter, `pointedIn`, the row it is on, and `moved`, the pointer a step away, `PointedWindow`, a window over lines within a height that scrolls only as far as the pointed line takes it, keeps that line's heading in view and counts the rows it shows, `OneLine`, one terminal row that cuts what would wrap, `QueryLine`, `query <text>` with a cursor while it is typed, and `Frame`, a screen within the terminal's height, its title, an optional bar, the body, a notice row kept whether or not it says anything and the hints, which hands the body the rows the rest leaves it |
| `/builder` | The interactive builder a program's `i` leaf opens |
| `/testing` | Captured streams, a stdin that claims to be a terminal, and a fake terminal of any size that resizes; `terminalStreams`, all three on a terminal but for those it pipes, and `refusedOffTerminal`, which holds a screen or a prompt to refusing with each stream alone off a terminal (`OFF_TERMINAL`); stubbed tools, beside the machine's own kept on PATH or passed through; free ports; a screen driver, `seeking` among its steps, which takes the signal listeners a view left off the process (`keepingListeners` for any other run); `runCaptured`, on a terminal under `tty` but for the streams it names `piped`, `startCaptured`, read while it runs, and `runSpawned`, a program run as a process of its own and waited out with every process it started; `usageError`, the run a usage error prints, `candidates`, what a completion offers, `surrounded`, which runs suggesters as a run does, under its variables and directory, as one completion request begun at `startedAt` when it is given, else each call with its own budget; `hermetic`; `refused`, `writeUnder`, and `snapshot` and `leavesUnchanged`, which prove an action wrote nothing; `assertRoutes(entry)`, which fails while the `routes.gen.ts` beside an entry is stale, naming the first line that differs; scratch directories and git repositories |
| `/git` | The root locator (`findRoot`), git queries, a scratch worktree's plan steps and the branch and clean-tree gate |
| `/routes` | `routesOf`, the `Routes` of the commands an entry module exports (`RoutesOptions`: its path, and the export that holds them, `COMMANDS` by default): the text of `routes.gen.ts`, the file beside it, the notes and the count of its commands and groups; `writeRoutes`, which writes that file unless it holds them already, or with `check` compares it alone and answers where it first differs (`RoutesWrite`, `RoutesDifference`), which the package's `cli-core routes` bin runs; a run never loads it |

`/ui` loads Ink and React. `/screen` loads them, and the view, only when a view opens, and the root, `/args` and `/config` never do, so a program that never draws a screen never loads them. `/git`'s queries, worktree steps and gate run the `git` binary, which the program's machine must have on PATH; `findRoot` runs nothing.

## Development

```sh
bun install
bun run type-check
bun run lint          # oxlint, type-aware, warnings denied, with the house rules in tools/lint/four7.mts
bunx oxfmt --check
bun run knip
bun run test          # the package's tests, the house rules' tests, and the README's program held to the consumer's
bun run build         # dist/: the JavaScript and declarations the package publishes
bun run consumer      # the packed package installed under pnpm outside the repository, type-checked and tested as a program uses it, the README's program run as its user runs it
```

`.github/workflows/ci.yaml` runs each of these on every pull request. To work on the package against a program that uses it, run `bun link` here and `bun link @four7/cli-core` in the program, then `bun run build` after each change. The program imports `dist/`, not the source.

## Releasing

A change a release should mention adds a changeset (`bunx changeset`). On `main`, `.github/workflows/release.yaml` gathers the pending changesets into a version pull request; merging it publishes the new version to npm with provenance, through npm's trusted publishing.

Releases are prereleases while `.changeset/pre.json` exists: each version pull request publishes the next `0.x.y-next.n` under the `next` dist-tag, which `npm install @four7/cli-core@next` takes, and `latest` stays where it was. `bunx changeset pre exit`, merged, makes the next version pull request publish the plain version under `latest`; `bunx changeset pre enter next` starts a new prerelease line.

## TODO

- Publish to [JSR](https://jsr.io) instead of npm, once JSR can serve this package to Bun. Two gaps block it today. JSR's npm layer ships `.tsx` files untranspiled ([jsr-io/jsr#996](https://github.com/jsr-io/jsr/issues/996)), so `/ui`, `/screen` and `/builder` fail on import. JSR also cannot declare Ink and React as peers ([jsr-io/jsr#880](https://github.com/jsr-io/jsr/issues/880)). Publishing will need a GitHub secret holding the JSR token that `release.yaml` publishes with.
