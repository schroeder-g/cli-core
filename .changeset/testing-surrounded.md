---
'@four7/cli-core': minor
---

`/testing`'s `surrounded({ env, cwd, budget, startedAt }, act)` runs `act`, a `suggestAsync` say, as a run's suggesters run, under the variables and directory it is given, the process's by default. Given `startedAt`, it runs as one completion request begun then: one deadline `budget` ms on, 130 by default, and work shared once across every suggester; without it, as any other run, each suggester's call with its own deadline and its own shared work. A program that wrapped its suggesters in an `AsyncLocalStorage` of its own to test them under another environment or a TAB's start calls `surrounded` instead.
