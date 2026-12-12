---
'@four7/cli-core': minor
---

The root exports `stdinOnce(stdin, what)`, which reads a stdin to its end as `stdinText` does, but only for the first reader of that stream in the process: a second is refused with `only one text may read stdin: <what> is the second`, exit 2, rather than read empty. The process's own stdin, which `stdinText` reads through Bun's reader, is guarded the same way. `textOption` reads `-` through it, so a program's own reader of stdin and a text option share one guard. A program that kept its own set of drained streams beside cli-core's calls `stdinOnce` instead.
