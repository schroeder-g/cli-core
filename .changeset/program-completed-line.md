---
'@four7/cli-core': minor
---

A run whose words a resolver completed tells its user what it ran: once a `Resolution` that `completes` (a pick) is spliced in, the run writes its completed line to stderr once, `→ <program> <words>`, the words shell-quoted as a dry run prints them, before the leaf's planner runs, before a screen or the builder opens, and before the run writes any line of its own, through `ctx.out` and `ctx.err` or as a refusal, a usage error or help. A run cancelled by a resolver writes none, and two picks in one run write one line. `ProgramSpec.completed(words)` restyles the line. A run a screen starts through `RunningProgram.run` writes its line too, since its user never typed it; the words the builder assembled write none, but a word picked after them writes the line of the whole run. A program that printed its own completed line from its planners and its refusal hook, tracking whether it was due, sets `completed` if its style differs and drops that code.
