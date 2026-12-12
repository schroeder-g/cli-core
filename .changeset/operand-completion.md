---
'@four7/cli-core': patch
---

A TAB at an operand group offers its verbs beside what its operand's value suggests, its verbs alone once an operand is typed, and its operand's suggestions alone after a `--`, which quotes an operand there, not a verb. A nested operand group's suggestions come from the operand typed before it, `spec beta task <TAB>` offering beta's tasks, and every suggester runs in the request's `Surroundings` as any other does.
