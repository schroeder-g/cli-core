---
'@four7/cli-core': minor
---

Every context carries `ctx.out` and `ctx.err`, which write one line to the run's stdout and stderr, and `ctx.colour`, `{ out, err }`, whether each of the two takes colour: a terminal, with `NO_COLOR` unset or empty in the run's `env`. A command that wrapped `ctx.stdout` in `lineWriter` writes through `ctx.out` instead, and one that judged colour from `isTTY` and `process.env.NO_COLOR` reads `ctx.colour`. The writers belong to the streams the run was given: a context copied over other streams keeps writing to the run's. `testContext` builds all three over the streams and `env` it is given.
