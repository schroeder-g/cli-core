---
'@four7/cli-core': minor
---

A step, and a `capture` or `captureOrFail`, can name the variables of the program's environment it does not inherit, through `unset`, so a detached daemon no longer carries its starter's session identity and needs no `env -u` in front of its command. What `env` gives is still set, even under a name `unset` lists. `--dry-run` prints the names under the step, `  unset: NAME, OTHER`, and `formatCapture` prints them after the variables it carries.
