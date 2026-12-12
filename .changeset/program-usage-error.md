---
'@four7/cli-core': minor
---

A command refuses a combination of arguments its parser cannot express by throwing a `UsageError(reason, { detail })`, which the run writes as it writes Optique's own parse errors: the usage that opens the leaf's help page and `Error: <reason>` on stderr, its detail indented under it, exit 2, and under a declared `--json` one JSON document on stdout, `{"error": <reason>, "detail": [<lines>]}`, `detail` left out when empty. A spec's `refusal` style applies to it no more than to a parse error. It is a `Refusal`, so code that catches refusals catches it too. A program that wrote its own usage line above a refusal throws a `UsageError` instead, and `/testing`'s `usageError` gives the run to compare it with.
