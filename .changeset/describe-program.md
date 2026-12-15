---
'@four7/cli-core': minor
---

Help text and JSON change: `help --json` prints the program's whole tree as one JSON object, where it printed a usage error or the root's page, and the root's help page gains a `Variables:` section. `describeProgram(program)` answers the same object to code, a `ProgramDescription`: `{ name, exits, variables, leaves }`, each leaf a `LeafDescription`, `{ path, spelling, description, built, fields, effects? }`, and each field a `FieldDescription`, `{ kind, names, metavar?, description, choices?, default?, required }`, its `kind` one of `operand`, `argument`, `option` and `passthrough`. A leaf's fields are each operand on its path, then its own options and arguments, then the globals its run takes. Its description is the one declared, with no ` (not built)`: `built` holds the state. `effects` is what the leaf declared, absent where it declared none. Every route loads once, and one that fails to load rejects as `<words> does not load: <reason>`. `describeProgram` takes what `program()` answered, not a copy of it.

`help --json` is answered whether or not the program declares `--json`, on one line of stdout, exit 0. `help <command path> --json` answers the leaves under that command in the same shape, an operand typed on the path read as one. A path that names no command is left to help as before.

`Variable` takes a `description`, and `Config` holds `variables`, each a `DeclaredVariable`, `{ name, description? }`, under its full name, prefix included: `<PREFIX>CONFIG` first, as the config file, then each declared one in order. The root's page lists them under `Variables:` after its flags, a variable with no description by its name alone, and the description carries the same list. A `Config` built by hand now needs `variables`.

`manifestAt` answers a description as help lists it: ` (not built)` closes that of a leaf whose route is `unbuilt`, and of a group none of whose leaves is built.

New from the package root: `describeProgram` and its three types, `DeclaredVariable`, `Effects`, `Write` and `effectsOf`, `NOT_BUILT_MARK`, and `tryLines(refusal)`, the `Try: ` lines cli-core writes after a refusal's reason, for a program that writes a refusal outside a run.
