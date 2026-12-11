---
'@four7/cli-core': patch
---

A help flag given as an option's value, `--title -h`, is that option's value and no help request, so the run loads its config as for any other value. It used to read the run as asking for help and skip the config.
