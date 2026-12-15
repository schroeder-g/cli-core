---
'@four7/cli-core': minor
---

An operand's `spareFor` names the verbs of its group that run without it, `spareFor: ['list']` say. A spared verb plans over the operand as typed, and its `resolve` is never asked, so `nt book list` lists every book where `nt book show` asks for one; a group spared opens its screen the same way. The builder asks none of them for the operand, and `RunningProgram.asks` counts it for none. Each name must be one of the group's commands, or the group throws as it is built. A program that kept its own list of the verbs an operand need not be resolved for, and skipped the resolver or the builder's field for them, names them in `spareFor` instead.
