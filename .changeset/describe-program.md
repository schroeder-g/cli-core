---
'@four7/cli-core': minor
---

Help text and JSON change: `help --json` prints the program's whole tree as one JSON object, where it printed a usage error or the root's page, and the root's help page gains a `Variables:` section. `describeProgram(program)` answers the same object to code, a `ProgramDescription`: `{ name, exits, variables, globals, leaves }`. `globals` is the flags every leaf takes, listed once. Each leaf is a `LeafDescription`, `{ path, spelling, description, built, fields, effects? }`: `spelling` is its commands and operands alone, each operand as `<METAVAR>`, its own arguments left out; `description` is the one declared, with no ` (not built)`, since `built` holds the state; `fields` is each operand on its path, then its own flags and arguments, the globals left out.

Each field is a `FieldDescription`, `{ kind, names?, metavar?, description?, choices?, default?, required, repeats?, secret? }`, its `kind` one of `operand`, `argument`, `flag` and `passthrough`. A key with nothing to say is left out: `names` is a flag's alone, and a flag with no `metavar` is a switch. `default` is the text help prints, so `3000` arrives as `"3000"`. A field whose name marks it a secret carries `secret: true` and never a `default`. `repeats: true` marks one that may be given more than once. An operand is described as its group's help page shows it, its choices and whether it may be left out included.

`effects` is an `EffectsDescription`, `{ reads?, writes? }`, absent where the leaf declared none. Each write is a `WriteDescription`, `{ record, mode? }`, never a bare string: a leaf that declared `writes: ['branch']` is described as `{ record: 'branch' }`. `effectsOf` answers `undefined` for a route not yet loaded, so read a tree's effects from `describeProgram`, which loads each.

The leaves include the builder's leaf, where the program has a group, and `completion`. `help` is not listed.

Every route loads once, and one that fails to load rejects as `<words> does not load: <reason>`: a `Refusal` stays a `Refusal`, its exit code, detail and `try` kept, and anything else is an `Error` with the cause. `describeProgram` takes the object `program()` answered, and throws a `TypeError` for a copy or a wrapper of one.

`help --json` is answered whether or not the program declares `--json`, on one line of stdout, exit 0, with a global before or after it. `help <command path> --json` answers the leaves under that command in the same shape, an operand typed on the path read as one, and loads the routes under that path alone. A path that names no command, and an option help does not take, are left to help as before. `--help --json` still prints the text page: the description is asked by the word `help`.

`Variable` takes a `description`, and a config from `defineConfig` holds `variables`, each a `VariableDescription`, `{ name, description? }`, under its full name, prefix included: `<PREFIX>CONFIG` first, as the config file, then each declared one in order. A config that declares `CONFIG` itself lists it once, with its own description. `Config.variables` is optional: a `Config` built by hand that leaves it out lists none. The root's page lists them under `Variables:` after its flags, a variable with no description by its name alone, and the description carries the same list.

`manifestAt` answers a description as help lists it: ` (not built)` closes that of a leaf whose route is `unbuilt`, and of a group none of whose leaves is built.

New from the package root: `describeProgram` and its types (`ProgramDescription`, `LeafDescription`, `FieldDescription`, `EffectsDescription`, `WriteDescription`), `VariableDescription`, `Effects`, `Write` and `effectsOf`, `NOT_BUILT_MARK`, and `tryLines(refusal)`, the `Try: ` lines cli-core writes after a refusal's reason, for a program that writes a refusal outside a run.
