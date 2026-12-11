---
'@four7/cli-core': minor
---

One rule now decides whether a run may ask its user anything: `interactive(streams, need)` is true only when stdin, stdout and stderr are all terminals, and for a `'screen'` stdin must also enter raw mode. A program run opens a group's screen or the builder only under it, `confirmed` asks only under it and otherwise refuses with `<what> needs --yes off a terminal`, and every screen refuses without it, so `prog > file` and `x=$(prog)` never ask a question or paint a screen. `assertTerminal` takes the run's streams, not its stdin alone.
