---
'@four7/cli-core': minor
---

A screen that lists rows builds on the screen kit from `/ui` in place of its own cursor and window. A `Pointer` (`{ key, at }`) follows its row by key as the rows are read again, reordered or filtered, and holds its place once that row is gone: `pointedIn(keys, pointer)` answers the row it is on, -1 over none, and `moved(keys, pointer, step)` the pointer a step away, held within the rows. `PointedWindow` draws `lines` within `height` rows, its `head` and the `a to b of n` count among them: it scrolls only as far as the pointed line `at` takes it, keeps that line's heading (`headingOf`) in view, and counts rows rather than lines where `rowLines` says which line each row is on. `OneLine` is one terminal row whose content is cut where it would wrap, and `QueryLine` draws `query <text>` with an inverse cursor while it is `typing`.
