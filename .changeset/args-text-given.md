---
'@four7/cli-core': minor
---

A `TextReader` carries `given`, whether its flag was on the line, so a command that reads a text on some of its paths alone asks first whether one was given and opens no editor on a path that needs none. A program that wrapped `optionalTextOption` to keep that answer beside a reader of its own reads `textOption`'s `given` instead.
