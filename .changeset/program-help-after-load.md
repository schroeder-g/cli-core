---
'@four7/cli-core': patch
---

Whether a run asks for help is judged by the tree it parses, once the commands its words name have loaded, so a help flag that is the value of an option only a routed leaf takes, as in `notes add --title -h`, is read as that value: the run loads its config and the session's contexts, as any run does, where it skipped them as for a help page. A program that stripped such a flag before the run to keep its config loading no longer needs to.
