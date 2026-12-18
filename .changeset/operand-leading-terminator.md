---
'@four7/cli-core': patch
---

An operand left out on a line that opens with `--` is spliced where the run reads it. `nt -- note show`, its note resolved to `1`, now announces and runs `nt -- note 1 show`, where it spliced the word after every other, `nt -- note show 1`, a line that ran differently when typed again. A leading `--` ends the options of the whole line, so a resolved word starting with `-` is spliced bare after its group's name, with no `--` of its own. Help, refusals and the routed view a program's `words` reads still take a leading `--` as quoting the one word after it.
