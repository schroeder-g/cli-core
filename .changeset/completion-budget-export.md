---
'@four7/cli-core': minor
---

`COMPLETION_BUDGET`, the 130 ms a completion request answers within where the program's `completion.budget` names none, is exported, so a test or a launcher reads the default budget instead of restating it.
