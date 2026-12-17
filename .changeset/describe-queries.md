---
'@four7/cli-core': minor
---

Two questions asked of a `ProgramDescription`, pure over it, so they read what `describeProgram` answered and what was parsed from `help --json` alike. `leavesTouching(description, record, how)` answers the leaves that declare `record` among the records they read (`'reads'`) or among those they write in any mode (`'writes'`), in the description's order; `record` is held to the description's own records. `isCommandPath(description, words)` says whether `words` are the path of a leaf or of a group above one: command words alone, each by its name, so an alias, a typed operand, no words and words past a leaf are not one. Both are exported from the package root.
