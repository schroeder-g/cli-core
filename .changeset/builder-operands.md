---
'@four7/cli-core': minor
---

The builder opens past an operand group. `nt i book alpha page` opens at `page` with BOOK filled in as `alpha`: each operand on the way is a field in its slot, those typed filled in and shown among the answers, and each left out asked before the leaf's own fields, so `nt i book` asks BOOK once a verb is picked. The line it assembles puts each operand back after its group's name, behind a `--` where it starts with `-` or names one of the group's verbs. Words past the builder's leaf that name no group, or a leaf, are refused as before, operands and all: `` `book alpha frob` names no command group ``. `openBuilder` takes the program's top-level commands as a fifth argument, which opens it past an operand, and `RunningProgram.asks` counts an operand left out as a field the builder would ask for.
