---
'@four7/cli-core': minor
---

`/testing`'s `candidates(stdout)` reads a program's `completion zsh` output as zsh's script reads it: each candidate it offers, in order, as its `name` and `description`, so a test compares what a word completes to without matching the output's separators.
