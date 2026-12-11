---
'@four7/cli-core': minor
---

`/testing`'s fake terminal takes a size: `screen({ columns, rows })` and `open(start, { columns, rows })` draw on a terminal of that size, 80 by 24 unless given. The output `screen` answers, a `TerminalOutput`, resizes as a window does: `out.resize({ rows: 10 })` takes the new size and emits `resize`, so a test can watch a view lay itself out again.
