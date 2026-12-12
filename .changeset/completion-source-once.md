---
'@four7/cli-core': patch
---

A TAB on an empty slot asks its source once. Where the source offered nothing, or the word typed was a lone dash, completion asked the command again with `--` to offer its flags, and that second pass asked every source of the slot again; it now asks for the flags alone, so a source `offering` reads, `choiceWord`'s and `nameListAsync`'s among them, answers once per TAB. Nothing changes in how a source is written.
