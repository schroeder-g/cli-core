---
'@four7/cli-core': minor
---

Help text changes for a leaf that declares effects: its help page gains a `Reads:` line and a `Writes:` line. `leaf({ …, effects: { reads, writes } })` states which of the program's records the leaf reads and writes, each write a record's name alone or `{ record, mode }`, the mode one of `replaces`, `appends` and `removes`. The page prints `Reads: spec, task` and `Writes: handoff (appends), board (replaces)` after the leaf's flags, the records in the order declared and a write with no mode as its name alone, then the leaf's own `footer` a paragraph below, above the program's footer and the exit codes. A line that would name no record is left out, so a leaf that declares no effects, or `effects: {}`, prints what it printed before, and no program's help changes until one of its leaves declares them.

A program names its records once, as the second type of `over`: `commands(config).over<Context, 'spec' | 'task'>()`. A leaf of those builders that names any other record fails to type-check. Left out, the type is `string`, so a program written before this release compiles unchanged. `LeafSpec`, `BareLeafSpec`, `LeafBuilder`, `CommandBuilders` and `Commands` each take the record type as their last parameter, `string` by default.

Declaring nothing and declaring `effects: {}` stay apart: the first says nothing of the leaf, the second that it reads and writes no record. A route's stand-in declares none until its leaf loads.
