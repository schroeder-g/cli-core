---
'@four7/cli-core': minor
---

An action takes `dryRun: 'self'` to answer `--dry-run` itself: the run calls it as any run does, and it reads `ctx.dryRun` to print its own preview, where the default, `'describe'`, prints `describe()` and runs nothing. A plan's `then` action answers the same way, after the plan's steps are printed. `readOnly` keeps meaning that the action writes nothing, so a write that previews itself no longer has to claim it.
