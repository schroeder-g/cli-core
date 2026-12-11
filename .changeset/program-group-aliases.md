---
'@four7/cli-core': minor
---

A group takes `aliases`, other words that name it. Each parses and runs as the group's name does, opens the group's screen or its help when named alone, and walks to it through `commandAt`, but completion never offers one and help does not list it as a command of its own, so a short form stays out of a TAB's list and a help page's.
