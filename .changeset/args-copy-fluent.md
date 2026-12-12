---
'@four7/cli-core': patch
---

A copy `copyOf` or `overriding` makes of a fluent parser is fluent over itself: its `.map`, `.optional`, `.withDefault`, `.multiple`, `.nonEmpty` and `.deferredValue` wrap the copy, with the members laid over it, where they wrapped the parser it was copied from and dropped those members. Nothing changes in how either is written.
