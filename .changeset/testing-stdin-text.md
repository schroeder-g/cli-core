---
'@four7/cli-core': minor
---

`stdin` from `@four7/cli-core/testing` takes `text`, held as given after its `lines` with no newline added, so a suite feeds a screen its keys from an ended stdin. A `stdin({ tty: true })` now takes raw mode, as a terminal does, so a screen or the builder opens over it; a suite that stood it for a terminal unable to enter raw mode writes `stdin({ tty: true, raw: false })`.
