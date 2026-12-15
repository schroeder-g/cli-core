---
'@four7/cli-core': minor
---

`/testing` exports `assertAgentReady(program)`, an assertion a program runs in its own suite that its tree is described for an agent. It reads what `describeProgram` answers and throws one `Error`: a first line `<program> is not described for an agent:`, then one indented line per failure, `<leaf's spelling>: <what it lacks>`.

A leaf fails with `has no description` where its description is empty, and with `<field> has no description` for each operand, argument or flag that has none, a flag named by its names joined with `/` and the others by their metavar. Once any leaf of the program's own declares `effects`, a leaf that declares none fails with `declares no effects`; `effects: {}` declares that a leaf has none. The builder's leaf and `completion` are cli-core's and do not count as a declaration, so a program that declares no effects is asked for none.

A leaf also fails where a record it declares has no name, holds a comma, a parenthesis or a space, which its `Reads:` or `Writes:` line would break at, or stands twice in one list.

No printed text and no JSON changes.
