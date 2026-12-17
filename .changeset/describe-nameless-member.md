---
'@four7/cli-core': patch
---

A program whose `commands` hold a parser that names no command, a hidden root argument that only a TAB reads say, is described: `describeProgram`, `help --json` and `assertAgentReady` threw ``described: `` is no leaf of the tree it was given``, and `help --all` printed a line holding the program's name alone. Such a member is no leaf: no words reach it, so the description, `help --all` and a help search leave it out. A run and a completion read it as before, so one program object serves both.
