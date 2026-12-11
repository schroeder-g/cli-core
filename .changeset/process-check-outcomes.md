---
'@four7/cli-core': minor
---

A check that throws no longer ends `runChecks` partway through its report: it fails with the error's message, and every check after it still runs and prints. `checkOutcomes` runs the checks the same way and answers each outcome under its name, in the order given, handing each on as it is ready, so a program can print its own report or JSON from the same run. The report writes every control character of a detail, a fix or an output line as text, so a check's output cannot drive the terminal.
