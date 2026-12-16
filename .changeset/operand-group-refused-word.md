---
'@four7/cli-core': patch
---

A run that stops at an operand group with an operand its value refuses is refused off a terminal too, as its screen on a terminal refuses it. `pr spec gamma`, where `SPEC` takes `alpha` or `beta`, now prints the group's usage, then ``Error: `SPEC`: Expected one of "alpha" and "beta", but got "gamma".``, and exits 2, off a terminal, under `--dry-run`, and on a terminal where the group opens no screen; it printed the group's whole help page to stderr, exit 2, without parsing the operand. Under nested groups the usage is the innermost group's, and the error is the first operand refused: `pr spec gamma task T1` refuses `SPEC` under `pr spec [SPEC] task`'s usage. A run whose operands parse still prints the group's page. A suite that pins the page for such a run should re-read it.
