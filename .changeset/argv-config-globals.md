---
'@four7/cli-core': minor
---

A program reads the root's options and words from cli-core in place of spelling them out: `isGlobal(token)` answers whether a token is an option every command takes, `--config FILE` and `--config=FILE` alike, a help flag among them, and `RESERVED_WORDS` holds `help` and `completion`, the commands cli-core adds at the root. The run reads `--config=FILE` as a global before the parse too, so globals alone in that form open the builder on a terminal.
