---
'@four7/cli-core': minor
---

`manifestAt(routes, path)` answers the `GroupManifest` of the group `path` names among a program's routes, by names or aliases, so a screen lists a group's commands without loading them, in place of a manifest file read beside the routes. `GroupManifest` gains `aliases`, an operand group's `operand` (`OperandManifest`, its metavar and description), and `groups`, the manifest of each group under it by name; `leaves` still names every command, a group's among them.
