---
'@four7/cli-core': minor
---

An action needs a `describe` only where `--dry-run` prints it. `Action` is now a union: an action that is `readOnly: true`, or that declares `dryRun: 'self'`, runs under `--dry-run` and may leave `describe` out, and any other action must still have one, so an action with neither is a type error rather than one that prints nothing under `--dry-run`. A program that stubbed `describe: () => []` beside `readOnly` or `dryRun: 'self'` drops the stub. A plan's `then` that reads or previews and has no `describe` adds no line to the plan `--dry-run` prints. `chosenPlan` still answers an action with its `describe`.
