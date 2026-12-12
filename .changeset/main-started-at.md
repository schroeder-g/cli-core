---
'@four7/cli-core': minor
---

`runMain` hands the program its process's start beside its arguments, `(argv, main) => …` with `main.startedAt` as `performance.timeOrigin`, in ms since the epoch. A program's `run` takes it as its `startedAt` option, so `runMain(nt.run)` counts a completion request's budget from the process's start, its module load included. A program that read its process's start itself, to count a TAB's budget from it, reads `main.startedAt`; one started by a launcher of its own passes the launcher's start as `startedAt` instead.
