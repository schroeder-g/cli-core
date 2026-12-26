---
'@four7/cli-core': minor
---

A screen takes a component's keys into its own table: `keysOver(table, get, set)` from `/ui` answers a `KeyTable` over the screen's state from a component's `KeyTable` over its own, `get` reading the component's part of the state and `set` putting the part a binding answers back. Each binding keeps its `keys`, `label`, `does`, `explains`, `shown`, `rank` and `keep`, a `STOP` or a `WAIT` it answers passes through as it is, and a binding that answers the part it read answers the screen's state as it is, without calling `set`.

A screen lists `...keysOver(table, (now: Screen) => now.part, (now, part) => ({ ...now, part }))(state)` before its own bindings. The getter's parameter is typed: nothing else in that expression names the screen's state, and without it the call does not compile. The component then takes a key both name, and the screen takes a key no binding of the component names in the state it is in, as a text field with nothing typed lists no `esc`. A component that binds `typed` takes every character, `?` and `q` among them. The screen's own row for a key its component takes still shows on the hint line and in the `?` list, so the screen sets that row's `shown` to `never` in the states the component takes the key.
