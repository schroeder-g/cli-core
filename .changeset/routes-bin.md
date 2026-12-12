---
'@four7/cli-core': minor
---

The package ships a bin, `cli-core routes [--check] [--export NAME] ENTRY`, which writes `routes.gen.ts` beside `ENTRY` and prints whether it changed, noting each command that loads with its group. `--check` writes nothing: it passes in silence on a fresh file and fails with exit 1 on a stale or missing one, showing the first line that differs and the command that rewrites it. What the generator refuses exits 2.
