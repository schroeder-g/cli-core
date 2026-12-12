---
'@four7/cli-core': minor
---

`/testing`'s `usageError(run, words, message, opts)` answers the run a usage error under `words` prints, for a test to compare a mistaken run against: nothing on stdout, and on stderr the usage that opens the words' own `--help` page, read through the program's `run`, then `Error: ` and the message; exit 2.
