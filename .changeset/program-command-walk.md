---
'@four7/cli-core': minor
---

A program walks its own command tree through cli-core instead of keeping a second record of it beside `group()`. `membersOf(parser)` answers the commands of a group in help's order, and nothing for a leaf; `commandAt(commands, path)` answers the command a path of words names among a program's commands, at any depth; and `isBuilt(parser)` answers whether a leaf has a planner other than `notBuilt`, or whether any leaf under a group has. `notBuilt` is one planner across every program, so a leaf planned by it is known as unbuilt whichever builders made it.
