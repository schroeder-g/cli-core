---
'@four7/cli-core': minor
---

`/testing` exports `globalSteps(globals)`: the builder's prompts for the globals as `drive` steps, each left as it is, then its `Run it?` answered yes. They are `--dry-run`, the `--json` and `--yes` that `globals`, the spec's `DeclaredGlobals`, declares, `--config FILE`, `-q, --quiet` and `-v, --verbose`. A suite that walks the builder to its end appends them to its own steps, so a new global or a reworded prompt changes one place.

`assertAgentReady`'s failure for a program whose leaves declare effects and which was given no records now names ``cli({ config, records })`` in place of ``commands(config, { records })``.
