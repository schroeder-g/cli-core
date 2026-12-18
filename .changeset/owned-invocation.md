---
'@four7/cli-core': minor
---

A planner reads on `ctx.invocation` where its leaf's own words start and where each operand on its path stands, and splices a picked word there with no search of its own.

`Invocation.leafAt` is the index in `words` of the first word after the leaf's name. `Invocation.operands` lists each operand group's operand on the leaf's path, outermost first, as an `InvokedOperand`, a new exported type: `group`, the path to its group; `word`, the word typed or spliced, a quoting `--` left out, none when left out; and `at`, the index in `words` where that word stands, past a quoting `--`, or where a word for it goes, after its group's name. Both are re-read from the words on each access, so a splice anywhere, a quoting `--` included, moves every later position past the words it inserted, and a splice after every word moves none. A planner that keeps `leafAt` in a local and then splices before it holds a stale number, and a spread of the invocation copies both values once. Before the run reads its command tree, and in `testContext`, `leafAt` is the words' length and `operands` is empty. An operand group's `over` still gets its typed `Operand<V>`, and the invocation's entry for that operand names the same word. An operand a resolver supplies is spliced where its entry's `at` says, the place it went before.

Breaking, at compile time only: `leafAt` and `operands` are required members of `Invocation`, so an `Invocation` built by hand, a test double say, fails to type-check until it declares both. An invocation cli-core builds, `testContext`'s included, carries them.
