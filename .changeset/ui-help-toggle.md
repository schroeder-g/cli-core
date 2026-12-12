---
'@four7/cli-core': minor
---

A screen opens and closes its `?` list from its own code: `useHelp()` answers `toggle()`, which opens the list or closes it if open, and `isOpen()`, which reads whether it is open as the last key left it, ahead of the next frame, where `open` is the value the frame was drawn with. A key table binds `?` to `toggle` through `listsKeys(help)` in place of handing each key to `answer` first.
