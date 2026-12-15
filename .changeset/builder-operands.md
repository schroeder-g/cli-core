---
'@four7/cli-core': minor
---

The builder opens past an operand group. `nt i book alpha page` opens at `page` with BOOK filled in as `alpha`: each operand on the way is a field in its slot, those typed filled in and shown among the answers, and each left out asked before the leaf's own fields, so `nt i book` asks BOOK once a verb is picked. The line it assembles puts each operand back after its group's name, behind a `--` where it starts with `-` or names one of the group's verbs. Words past the builder's leaf that name no group, or a leaf, are refused with the words typed, operands and all, `` `book alpha frob` names no command group ``, exit 2; on the command line too, so `nt i nope` prints that line where Optique's usage error listed the groups under the builder's usage. `openBuilder` takes the program's top-level commands as a fifth argument, which opens it past an operand, and `RunningProgram.asks` counts an operand left out as a field the builder would ask for.
