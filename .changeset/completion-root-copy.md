---
'@four7/cli-core': patch
---

The root parser that completion wraps to offer a command's flags is copied by its property descriptors. The spread it was copied with dropped what Optique keeps out of a spread's reach, its parse lanes among them, so the program a run parses keeps them now, as `copyOf` keeps them.
