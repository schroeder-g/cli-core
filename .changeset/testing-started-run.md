---
'@four7/cli-core': minor
---

`/testing`'s `runCaptured` takes `{ tty: true }` after the run's options, which makes stdin, stdout and stderr all claim a terminal, as a run at a shell's prompt sees them. `startCaptured` starts the same run and answers at once: its `stdout()` and `stderr()` read what the run wrote so far, and `done` its end, for a leaf that runs until a signal ends it. Both hand the run every option they are given.
