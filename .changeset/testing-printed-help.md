---
'@four7/cli-core': minor
---

`/testing` exports `printedHelp(run, words, opts)`: what `<words> --help` prints to stdout, run in the suite's own process over `opts`, off a terminal, as `runCaptured` runs it. A help that exits non-zero throws `<words> --help exited <code>: <stderr>`. It keeps no page and picks no working directory: a suite that reads one page many times, or runs from a directory of its own, holds both.
