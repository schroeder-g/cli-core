---
'@four7/cli-core': minor
---

A program takes a text with `textOption` from `/args`: `--note TEXT` inline, `--note -` from stdin, or, left out on a terminal, written in `$VISUAL`, then `$EDITOR`, then `vi`, opened on a temporary file whose `suffix` the program chooses, with Ctrl-C left to the editor. Left out off a terminal, it is refused naming both forms. The option's value is a reader the planner or action awaits with the run's context, so help and completion read nothing, and whether the run is on a terminal is judged by the context's streams. The text is trimmed, an empty one is refused, and a second text asking for the same stdin is refused. `optionalTextOption` is the same option, `undefined` when left out.

The root exports `stdinText`, which reads a stream to its end as one text. It reads the process's own stdin through `Bun.stdin.text()`, since Bun's `process.stdin` over a regular file, a `< file` redirect or on Linux a spawn's Blob, yields nothing once a tick has passed since it was made, and a run makes it when it starts.
