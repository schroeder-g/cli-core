---
'@four7/cli-core': minor
---

`operandGroup` builds a group that reads one optional operand between its name and its verbs, `spec [SPEC] COMMAND`. Its `operand` (`OperandSpec`) takes a metavar, an Optique value parser, sync or async, a dependency or a value derived from one, and a description help lists under the usage. A word naming a verb is that verb, so `spec show` runs `show` with no operand, and `spec -- show show` quotes the one word after `--` as the operand; the globals may sit before or after the operand, and no word after the verb is ever read as it. Its verbs plan and run over the context `over(ctx, operand)` gives, where `operand` (`Operand<V>`) is `{ word, value }`, the word typed and its parsed value, both absent when none was typed. An operand group may hold another, whose value derives from the outer one's, and help prints the operand before `COMMAND`.
