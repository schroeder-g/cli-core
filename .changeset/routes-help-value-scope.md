---
'@four7/cli-core': patch
---

A routed run whose help flag is the value of an option the named leaf takes loads what any run of its words loads, each operand group's `scope` among them, so the leaf plans over its operands. `pr spec alpha show --summary -h` now runs `show` with `ctx.spec` read from `alpha` and `summary` set to `-h`; through routes it ran `show` with no `spec` on its context, since the run was routed as help and help loads no scope. The eager tree already did this. A run whose flag does ask for help, `pr spec alpha show -h`, still loads the leaf alone, and no route loads twice in one run. A suite that pinned the run without its operand should re-read it.
