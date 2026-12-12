---
'@four7/cli-core': minor
---

A lazy group's `load` takes the run's command words, as the program's `reader` reads them, `help` or `completion SHELL` ahead of the group's name included. A wide group can load only the part those words name, so a TAB or one command's run no longer loads every command under it; a `load` that takes no argument loads the whole group as before. `assertManifest` loads the group for its own path, its name alone.
