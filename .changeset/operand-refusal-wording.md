---
'@four7/cli-core': patch
---

A run refused for a verb from below an operand group typed where the group's operand goes is worded as Optique words a run's stray word under a plain group. `pr spec log`, `log` a leaf of `spec`'s `task`, now prints `Error: Unexpected option or argument: "log".` above its `Try:` line, and its `--json` document's `error` reads `Unexpected option or argument: "log".`; both read ``Unexpected option or subcommand: `log`.``, the wording Optique gives help, not a run. On a terminal the word is coloured as a run's argument, where it was styled as an option name. Help past an operand group keeps Optique's help wording, ``Unexpected option or subcommand: `nosuch`.``, which is what `pr help dev nosuch` and `pr dev nosuch --help` print under a plain group, and every other run past an operand group already printed the run wording. A suite that pins the old wording for `pr spec log` should re-read it.
