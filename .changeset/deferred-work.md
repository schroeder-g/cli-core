---
'@four7/cli-core': minor
---

Printed text and JSON change in the places below; a suite that pins one of them changes with it.

`--version` is listed where a program declares a `version`: the root's help page prints `--version` last under its flags, with `Print the version.`, and `help --json` and `describeProgram` hold it last in `globals`. An unknown root option near it, `<program> --verison`, gains `Try: <program> --version`. A program that declares none lists it nowhere, and no usage line or completion offers it.

`help <words>` that matches nothing prints a `Try:` line for each command the words are near, spelled as the same words refused without `help` are, ahead of `Try: <program> help --all`; the JSON document's `try` array holds them in the same order. An operand in such a spelling is its `<METAVAR>`.

A word near a group's alias is spelled through that group, as a word near its name is: with `audit` aliased `au`, `<program> ua log` now ends on `Try: <program> audit log`, where it printed no `Try:` line. `Leaf`, as `leavesOf` answers it, gains `groups`, each group on its path as its name then its aliases.

A run that stops at an operand group reads `--config`, `-q` and `-v` typed past an operand a `--` quotes, `<program> spec -- claim -q`, and past a root word a `Fallback` routed to that group, on a terminal's screen and off one. Before, they were read only ahead of the `--`, so the screen opened at the default log level over the default config.

An `OperandSpec.description` handed an Optique `message` by code that is not type-checked reads as the message's text. `help --json`, `help <word>`, `help --all` and a refusal spelled through the group exited 1 on `rawText.replace is not a function`.

`help --json` and `describeProgram` gain keys; the document's `version` stays `1`.

- The program: `brief` and `description`, as the spec gives them, each left out where it gives none.
- A variable: `key`, the config file's key it sets, dotted. The variable naming the config file has none unless the program declares it with a path. `VariableDescription`, and so `Config.variables`, holds it too.
- `globals`: `-h`/`--help`, `Show help information.`, after the program's own and ahead of `--version`.
- A field: `excludes`, the fields no run takes beside it, each by its first name or its metavar, and `oneRequired: true` where exactly one of the field and those it excludes must be given. `-q` holds `excludes: ["-v"]` and `-v` holds `excludes: ["-q"]`. Each field of a required one-of keeps `required: false`.
- An `operand` field: `group`, the path to the group whose name it follows, and `verbs`, that group's command words, names and aliases. A value that is one of them, or that starts with `-`, is typed after a `--`.
- A leaf: `aliases`, the other words that name it, left out where it has none, and `core: true` on a leaf cli-core added, the builder's and `completion`.
- `groups`, a new list between `globals` and `leaves`: each group above a leaf described, in the tree's order, as `{ path, description, aliases?, screen }`, `screen` whether its name alone opens a screen on a terminal. `help <path> --json` and a search under `--json` list the groups above the leaves they print.

The root exports `GroupDescription`. In TypeScript a `FieldDescription` of kind `operand` now requires `group` and `verbs`.

`manifestAt` answers `built` beside the group's description and `leavesBuilt`, whether each command of `leaves` is built, by the same names. Each description still closes on ` (not built)` where its state is false. Both keys are required on `GroupManifest`.

`/testing`:

- `usageError(run, words, message, opts, lines)` takes a fifth argument, the lines a refusal prints after `Error:`, each `Try:` line and the `Find a command:` line, and answers them in `stderr` after the `Error:` line. Without it the answer is unchanged.
- `assertAgentReady` also fails for a global with no description, on a line `  <program>: <its names> has no description`, the names joined by `/`. It tells cli-core's own leaves by the description's `core`.
