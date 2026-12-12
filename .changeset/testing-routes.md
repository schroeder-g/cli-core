---
'@four7/cli-core': minor
---

`/testing` gains `assertRoutes(entry, { export })`, which fails while the `routes.gen.ts` beside an entry is stale or missing, naming the first line that differs and the command that rewrites it, so a program's suite holds its routes to its commands.
