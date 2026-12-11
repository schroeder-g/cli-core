---
'@four7/cli-core': minor
---

A program spec's `globals` opts into two more globals: `--json`, "Print the result alone, as JSON.", and `--yes`, "Answer yes to every confirmation." Each is listed under Flags with the other globals, parses wherever they do and is offered by completion, and every command reads it from its context as `ctx.json` and `ctx.yes`, false where the program declares neither. An action runs with the context its leaf planned over, so it needs no rebinding to see them. `confirmed` takes the run's `--yes` when its caller passes none, and `withGlobals` takes the declared globals as its second argument.
