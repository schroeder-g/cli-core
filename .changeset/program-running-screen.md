---
'@four7/cli-core': minor
---

A screen reaches the program it was opened in. Beside the run's context, a group's screen gets a `RunningProgram`: `run(argv)` runs another command in the same session, under the globals the run was given, and answers its exit code; `builder(path)` opens the builder at a group, the root by default, and runs what it assembles; `builds(path)` and `asks(path)` say whether the leaf at a path is built and whether it takes a field the builder would ask for; and `help(path)` and `usage(path)` write a help page or its usage to stderr. Each loads the lazy groups its path needs. A program spec takes a `screen` of its own, which opens in place of the builder when the program runs with globals alone on a terminal, with no dry run asked, and gets the same two arguments. A screen written over the context alone still type-checks and runs.
