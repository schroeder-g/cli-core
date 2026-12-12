---
'@four7/cli-core': minor
---

A program that builds a command with Optique's `command` itself, rather than through `group()`, gives it the help page a group has with what the root entry now exports: `synopsis`, the usage line that folds a group's commands into `COMMAND [ARG...]` after its flags, and `section`, which lists a parser's entries under a heading, `COMMANDS_SECTION` or `FLAGS_SECTION`. `BUILDER` names the leaf that opens the builder, `i`, unless a spec's `builder` names another.
