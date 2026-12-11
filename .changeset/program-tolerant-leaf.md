---
'@four7/cli-core': minor
---

A leaf marked `tolerant: true` runs where a root or a config refusal would end any other run, so a program's `doctor` can report what is wrong rather than be stopped by it. A root the spec's `root` refuses gives a context whose `root` is the working directory, and a config file that fails falls back to the variables laid over the defaults, or to the defaults alone where the variables fail too. The leaf reads what it went past on `ctx.tolerated`: the root's refusal message, and the config's with what was read instead, `'variables'` or `'defaults'`. A leaf not marked runs exactly as before, and its context carries no `tolerated`.
