---
'@four7/cli-core': minor
---

An operand group's operand can be resolved when it is left out: `OperandSpec.resolve` takes a `Resolver`, a `picker` say, which is asked before the verb plans, with the operand's metavar and the run's words. Its word is parsed by the operand's value, a word the value refuses being a usage error, and spliced into `ctx.invocation` right after the group's name, wherever the globals stand, behind a `--` where it starts with `-`; the verb's context gets it as the `Operand`, word and value, and a word that completes writes the completed line once, nested groups' operands and a leaf's resolved argument after them sharing one line. A resolver that cancels ends the run with exit 0 and nothing printed. `LandedOperand.at` says where among the words an operand stands, or would stand when left out: right after its group's name.
