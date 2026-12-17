---
'@four7/cli-core': minor
---

Breaking, within the prerelease: a write of a leaf's `effects` names its mode. `Effects.writes` is `readonly Write<R>[]`, where it also took a record's bare name: `writes: ['board']` no longer type-checks, and a leaf built with one, or with a mode that is none of `replaces`, `appends` and `removes`, is refused as it is built, `<leaf> declares a write of <record> with no mode: replaces, appends or removes`. Write `{ record: 'board', mode: 'replaces' }`, or `replaces('board')`.

Help text changes with it: a `Writes:` line prints every record with its mode, `Writes: task (appends), board (removes)`, never a record's name alone.

`describeProgram` and `help --json` keep their shape. A `WriteDescription` is still `{ record, mode }` and no other key; `mode`, which was left out for a write declared by its bare name, is now always there, and the type says so. The format's `version` stays `1`.

The builders `commands(config, …).over<C>()` answers gain the writes by their mode, typed to the program's records: `replaces(...records)`, `appends(...records)` and `removes(...records)`, each answering one `Write` per record named, and `writing(mode)`, which builds any of the three. `effects: { reads: ['spec'], writes: [...appends('handoff'), ...replaces('board')] }` declares what the same writes written by hand do. `writing` is exported from the package root too, over any record, with the types `WriteMode` and `Writing`.

`CommandBuilders` gains those four and `refusingGroup`, so an object typed as one by hand needs them.
