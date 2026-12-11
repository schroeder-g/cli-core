---
'@four7/cli-core': minor
---

A list of names can complete against names a program fetches. `nameListAsync` takes a source that answers asynchronously, reads it once, and bounds it by an optional `deadline` in milliseconds: past it, the source's signal aborts and the list knows no names, as it knows none when the source fails. It offers at most 200 names, and only names that are one printable word of at most 200 code points, so a source the program does not control cannot write control sequences into the shell. `scopedNameList` reads the names in the scope of a value parsed before them, through Optique's dependencies: the source is given what a `dependency` option parsed, or `defaultScope` when it parsed nothing. `nameList` and `names` over a synchronous source behave as before.
