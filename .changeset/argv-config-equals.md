---
'@four7/cli-core': patch
---

A group's screen, which opens before the parse, reads the config file `--config=FILE` names, as it reads the one `--config FILE` names; it used to load the default file for the `=` form. `configFromArgv` reads both forms, and the first one written wins, since the parse refuses a second.
