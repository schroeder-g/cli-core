---
'@four7/cli-core': minor
---

A `Check` takes a `fix`, the fix its failure shows when its `run` throws, so a check whose probe can throw no longer catches its own error to keep the fix: `runChecks` prints `✗ <name> <message> — <fix>` and `checkOutcomes` answers the outcome with that `fix`. A check that declares none fails as before, with its message and an empty fix.
