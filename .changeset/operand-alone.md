---
'@four7/cli-core': minor
---

An operand group's `alone` names the verb a run of the group's name and its operand, and nothing more, runs where no screen opens: off a terminal, or under `--dry-run`, which describes the verb as its own run would. `nt book alpha` runs `nt book alpha show`, the verb put after the operand, its globals wherever they stood; on a terminal the group's screen opens instead, if it has one, and with no operand typed the group is listed, as before. The verb must be one of the group's commands, or the group throws as it is built. A program that rewrote such a run's argv itself, to put the verb in, sets `alone` instead.
