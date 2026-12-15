---
'@four7/cli-core': minor
---

Help text changes: a command that only refuses now ends its description with ` (not built)` wherever it is listed. A leaf planned by `notBuilt`, and a `group` or `operandGroup` none of whose commands `isBuilt`, carries the mark in its own description, so its group's page, the root's page, its own help page, a completion candidate's description and the builder's menu all print it, and a group with one built command prints none. A suite that pins the listing line of an unbuilt command adds the mark to it.

`routes.gen.ts` changes text for a program with such a leaf: `Route` gains `unbuilt?: true`, which `cli-core routes` and `routesOf` write as `unbuilt: true,` after the route's aliases for each leaf `isBuilt` denies, the route's `description` staying as the command declared it, without the mark. A route's stand-in is marked from that record and `isBuilt` answers false for it, so help marks an unbuilt leaf, and a route group that holds no other, with nothing loaded. A generated file written before this release is stale where it has such a leaf: `cli-core routes --check` and `assertRoutes(entry)` fail on it until `cli-core routes` runs again. A hand-written route of an unbuilt leaf adds `unbuilt: true` to be marked before it loads. `NOT_BUILT_MARK` is the mark in `src/core/builders.ts`.
