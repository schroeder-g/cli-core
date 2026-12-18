---
'@four7/cli-core': minor
---

`testContext` takes `words` and `program`, the words the run was typed as and the program's name its invocation holds, so a planner or a picker that reads `ctx.invocation` runs over a test context. Its invocation writes the completed line as a run's does: once a completing splice makes it due, `→ <program> <words>` goes to the context's stderr ahead of the next line `ctx.out` or `ctx.err` writes, or as `ctx.invocation.flush()` is called. A suite that spliced a completing word into a test context and read its stderr now finds that line there.
