---
'@four7/cli-core': minor
---

`suggested(options, ask, none)` from `@four7/cli-core/testing` runs `ask` as one suggester under `surrounded`'s options, as a TAB asks it: handed the `Surroundings` it would get, answering by their deadline, and `none` once the deadline passes, the signal aborts or `ask` throws. A suite that tested a completion source by wrapping it in `offering` inside `surrounded` to catch its surroundings calls `suggested` instead.
