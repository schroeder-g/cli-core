---
'@four7/cli-core': minor
---

A program measures a screen's hint line without drawing it: `hintLine` from `/ui` answers the text `Hints` draws for a list of hints, and `hintWidth` the columns it takes, so a screen can fit its other lines around the hints. `Hints` draws through `hintLine`, so the two always agree.
