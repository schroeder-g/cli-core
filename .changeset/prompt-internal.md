---
'@four7/cli-core': minor
---

Compile break for code that imports `lineReader` or `LineReader` from `@four7/cli-core`: the root no longer exports them. They were the runner's own reader of a run's stdin for `ctx.prompt`, public only by a blanket re-export, and nothing public replaces them: a command asks through `ctx.prompt(question)`, which a run still answers from its stdin as before, and a program that reads stdin itself calls `stdinOnce` or `stdinText`. No behaviour changes.
