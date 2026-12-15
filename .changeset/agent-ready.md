---
'@four7/cli-core': minor
---

`/testing` exports `assertAgentReady(program)`, an assertion a program runs in its own suite that every leaf of its tree is described for an agent. It reads what `describeProgram` answers and throws one `Error`: a first line `<program> is not described for an agent:`, then one indented line per failure, `<leaf's spelling>: <what it lacks>`.

A leaf fails with `has no description` where its description is empty, and with `<field> has no description` for each operand, argument, flag or passthrough that has none: a flag is named by its names joined with `/`, an operand or argument by its metavar, and a passthrough as `what it passes through`.

Once one leaf the program built declares `effects`, every leaf that declares none fails with ``declares no effects: `effects: {}` declares that it has none``. `effects: {}` is itself a declaration: it passes for its leaf and asks effects of every other. The two leaves cli-core adds, the builder's and `completion`, always declare theirs and are not counted, so a program none of whose leaves declares effects is asked for none.

No printed text and no JSON changes.
