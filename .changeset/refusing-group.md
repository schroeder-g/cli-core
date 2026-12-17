---
'@four7/cli-core': minor
---

`refusingGroup(manifest, plan)`, beside `group` among the builders, builds the group a `GroupManifest` names from its words alone: each of `leaves` a leaf by its word and description that declares `effects: {}` and is planned by `plan`, a planner that refuses, then each of `groups` built the same way, with the manifest's `aliases`. `refusingGroup(manifest, notBuilt)` reserves a group's words ahead of its commands: help marks it and each leaf ` (not built)` and a run of one is refused `not built yet`. Any other planner that throws a `Refusal` leaves the leaves built and refuses each run in its own words. A manifest with no leaf and no group is refused as `group` refuses one, and a manifest that names an `operand` is refused: no value parser is known for it.
