---
'@four7/cli-core': minor
---

A program's `run` takes an `env`, the process's by default, and the config's variables are read from it. The context hands it on as `ctx.env`, beside `ctx.cwd`, the directory the root was located from, so a test runs a program under an environment of its own without touching the process's, and a command reads its variables from the run rather than from `process.env`. `testContext` builds both, over an empty environment.
