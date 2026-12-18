---
'@four7/cli-core': minor
---

A fallback's `complete` is handed `nextQuoted` after `next`, whether a `--` quotes the word after the one completed past, as `lookup` reads `OperandSite.nextQuoted`, so `nt alpha@p2 -- show <TAB>` can complete as the long form reads a quoted `show`. A `complete` that takes four parameters compiles and runs as it did.
