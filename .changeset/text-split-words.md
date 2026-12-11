---
'@four7/cli-core': patch
---

The builder reads back every value of a repeated field as it wrote it. `splitWords` reads the `$'…'` form `shellWord` writes for a value holding a control, a bidi override or a zero-width character: `\n`, `\t`, `\r`, `\e`, `\\`, `\'` and `\xNN` bytes, decoded as UTF-8. Such a value survives an edit in the builder instead of coming back with a stray `$` and its escapes as text.
