---
'@four7/cli-core': minor
---

`runMarker` takes the glyph its line opens with, `▶` by default: `runMarker('nt', { glyph: '' })` writes `nt started <name> at <time>`, for a program that prints no glyphs. `beginRun`, `lastRunOffset`, `linesSince` and `LogFollower`'s `marker` all read the runs by the marker they are given, so a program that passes its own marker to each finds its runs the same way.
