---
'@four7/cli-core': patch
---

Globals alone with `--config FILE` open the builder on a terminal, as they do with `--config=FILE`, and the command the builder assembles runs with that file; the space form used to fall through to the parse and refuse the run. A token following a valued global is read as its value, whatever it reads as, so `--config -h dev` names a group alone too.
