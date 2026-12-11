---
'@four7/cli-core': minor
---

`/testing`'s `assertManifest(lazy)` loads a lazy group and fails unless its manifest is that group as the group's help page shows it: its name, its description, and each command's name and description in order. The error shows both, so a manifest that drifted from its group is caught by a test rather than by a user who reads one help page before the group loads and another after.
