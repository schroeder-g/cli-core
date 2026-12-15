---
'@four7/cli-core': minor
---

A group holds one command or more: `commands` is a plain array, `readonly CommandParser<C>[]`, where it was a tuple of two or more, so a group whose commands are mapped or filtered from a list type-checks without a helper that asserts its length. A group of one parses, runs and lists its one command on its help page as any group does, and a group of none throws `<name> holds no command` as it is built, as does a route group with no members, where a route group of one stands in until it is named. `GroupMembers`, the tuple type, is gone.
