---
'@four7/cli-core': minor
---

Help text changes: every group's help page and the root's gain the line `Find a command: <program> help <word>` ahead of the exit table, a refused word near no command gains it after its `Error:` line, `help <word>…` searches the tree where it printed a usage error, `help --all` lists every leaf where `--all` was refused, and under a root fallback `help <operand>` no longer prints the page of the operand the word names.

`help <word>…`, where the first word names no top-level command, loads every route and prints one line for each leaf that holds every word, case aside, in its spelling past the program's name (an operand as `<METAVAR>`), its description or the name of a record it reads or writes. A line is the leaf's full spelling, padded to the longest, two spaces, then its description, ` (not built)` closing an unbuilt leaf's; exit 0. With `--json` it prints the description `help --json` prints, its `leaves` cut to the matches. The builder's leaf and `completion` are searched and listed as `help --json` describes them; `help` is not. A leaf's aliases and a write's mode are not searched.

Nothing matched is a refusal, exit 2: `no command matches <words>`, the detail `Records a command reads or writes: <records>` where the tree declares any, and `Try: <program> help --all`. Under a declared `--json` it is the refusal's JSON document, as any refusal's.

`help --all` prints every leaf's line in the tree's order, and `help <command path> --all` the leaves under that command; with `--json` the JSON is printed instead. `--all` is read only after the word `help`.

A first word that names a top-level command, an alias of one, the builder's leaf, `help` or `completion` prints that command's help page, as before, and a later word it cannot place is refused as before.

`help` no longer consults `ProgramSpec.fallback`: `help <word>` searches for the word, where it printed the page of the operand the lookup answered or the note of a word not looked up. `<word> --help` still falls back, and a lookup is asked with `purpose: 'help'` only for it. A word the lookup answers that names a leaf below the fallback's group is put behind a `--`, so it stays the operand.

`--help --json` and `<command path> --help --json` now print what `help --json` and `help <command path> --json` print, where they printed the text page.

The pointer: a help page that lists commands, the root's and every group's, an operand group's among them, prints `Find a command: <program> help <word>` as its own paragraph after the program's footer and ahead of `Exit codes:`. The root's page prints `Every command: <program> help --all, or as JSON: <program> help --json` as the paragraph before it. A leaf's page prints neither. A run refused for a word that no command of the group it reached reads, and that is spelled as none, prints the `Find a command:` line on stderr after its `Error:` line; it is not in the refusal's JSON. A suite that pins a group's page, the root's page or such a refusal to its last line changes, and so does one that holds such a refusal to `usageError` from `/testing`, which answers the usage and the `Error:` line without the line. `ProgramSpec.search: false` prints both lines nowhere and leaves `help <word>` and `help --all` working.
