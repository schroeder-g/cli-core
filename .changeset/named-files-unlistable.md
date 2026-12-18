---
'@four7/cli-core': patch
---

`namedFiles().list()` answers nothing only when its directory is absent. A directory it cannot list, one it may not read or a path that is no directory, is refused with `cannot list <dir>: <reason>`, exit 2, where it was listed as empty, and so is `assertSaved`, which said `no <noun> is named <name>` of a file that may well be saved.
