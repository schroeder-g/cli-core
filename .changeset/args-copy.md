---
'@four7/cli-core': minor
---

`/args` exports `copyOf(parser)`, a parser copied by its property descriptors, and `overriding(parser, own)`, such a copy with `own`'s members laid over it, for a program that wraps a parser's `parse` or `suggest`. A spread copies only the enumerable members, and drops what Optique keeps out of its reach, such as a dependency's metadata and the fluent modifiers, so a program that copied a parser by hand with `Object.getOwnPropertyDescriptors` takes these instead.
