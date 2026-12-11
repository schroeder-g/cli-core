---
'@four7/cli-core': minor
---

A `Refusal` takes `detail`, lines shown under its reason, and a `code`, the exit code, `REFUSED` when absent. A program run writes it to stderr as `error: <reason>` with each detail line indented by two spaces, every control character shown as text, and exits with its code; a spec's `refusal` writes it in the program's own style instead. Under a declared `--json`, the run also answers one JSON document on stdout, `{"error": <reason>, "detail": [<lines>]}`, `detail` left out when empty, and a usage error answers `{"error": <Optique's error text>}` beside the usage and error it writes to stderr, so every program answers `--json` the same way.

Every help page closes on one line of exit codes after the program's footer, `Exit codes: 0 done; 1 failed; 2 refused or a usage error; 130 interrupted.`, cli-core's own table, `EXIT_CODES`, unless the spec declares its own `exits`.
