---
'@four7/cli-core': minor
---

JSON changes: `help --json` and `describeProgram` gain a `records` key, and `assertAgentReady` fails a program it passed. `commands(config, { records: ['spec', 'task'] })` takes the program's records as a value, each named once, and infers their type from the list, with no `as const`: `over<Context>()` then answers builders, a `program` and a description typed over `'spec' | 'task'`. A leaf of those builders that declares any other record still fails to type-check, and is now also refused as it is built, a route's as it loads: `<leaf> declares the record <record>, which is none of the program's: spec, task`. A list that names a record twice is refused where `commands` is called, `records names <record> twice`.

`over<Context, 'spec' | 'task'>()` with no list still compiles and still holds each leaf to the type: the records are then a type and no value, so nothing lists them and no built leaf is checked. Given a list, `over`'s second type may name fewer of its records and no other.

The description carries the list as `records`, in the order given, between `variables` and `globals`, on the whole tree and on `help <command path> --json` alike; a program given no list has no `records` key. The format's `version` stays `1`: the key is new. `ProgramDescription`, `LeafDescription`, `EffectsDescription` and `WriteDescription` take the records as a type parameter, `string` by default, and `describeProgram(program)` answers a `ProgramDescription<R>` over the program's own, so `description.leaves[0].effects.reads` is a list of the program's records. `DefinedProgram` takes the same third parameter and holds the list as `records`; `CommandsOptions` and `ConfiguredCommands` take it too.

`assertAgentReady` gains one failure: a program one of whose own leaves declares `effects`, `effects: {}` among them, and which was given no `records`, fails with `  <program>: its leaves declare effects and it was given no records: \`commands(config, { records })\` names them`, after the globals' lines and before the leaves'. A program that names its records through `over`'s type alone now fails the assertion until it passes the list.
