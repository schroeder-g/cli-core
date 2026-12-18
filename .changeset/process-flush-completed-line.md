---
'@four7/cli-core': minor
---

`spawnChild` and `runChecks` take a run's context, or any `RunStreams`, streams carrying the run's invocation, and write the run's due completed line before the child starts or the report begins, so the line no longer lands after output written past the run's writers. `runChecks` still takes a bare stream, which flushes nothing.
