---
'@four7/cli-core': minor
---

A screen takes a component's keys into its own table: `keysOver(table, get, set)` from `/ui` answers a `KeyTable` over the screen's state from a component's `KeyTable` over its own, `get` reading the component's part of the state and `set` putting the part a binding answers back. Each binding keeps its `keys`, `label`, `does`, `explains`, `shown`, `rank` and `keep`, and a `STOP` or a `WAIT` it answers passes through as it is. A screen lists `...keysOver(table, get, set)(state)` before its own bindings, so the component takes a key both name, and the screen takes a key the component does not list in the state it is in, as a text field with nothing typed lists no `esc`.
