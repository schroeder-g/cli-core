---
'@four7/cli-core': minor
---

`useScreen` runs on the key table, so its `onKey` may answer `STOP`: the keys after it in the same write go unread, as they do after q, where they used to reach `onKey` once the screen had handed over or ended. `onKey` is handed the keys the table reads and nothing else: a ctrl or meta chord and a key Ink names nothing for, F5 among them, no longer reach it, and a forward delete reaches it as backspace (`key.backspace`). Every other key reaches it as before, with the row the cursor is on.
