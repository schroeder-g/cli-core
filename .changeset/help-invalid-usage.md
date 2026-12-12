---
'@four7/cli-core': patch
---

`help` naming a command that does not exist, as in `fx help dev frob`, prints the usage of the command it reached, `fx dev`, then the error, exit 2. It printed the root's usage, then Optique's whole grammar, every command's usage line, above the error, and the same grammar reached the `{"error": …}` document under `--json`.
