---
'@four7/cli-core': minor
---

A `FallbackNote`'s `unread` arm carries `screens`, whether a group's screen would open for the run, as the lookup's `OperandSite.screens` says: a run on a terminal with no `--dry-run` and no help flag among its options. A fallback's `explain` reads it to say what the long form would do, instead of judging the run's streams and options itself.
