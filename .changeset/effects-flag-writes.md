---
'@four7/cli-core': minor
---

Help text and `help --json` change for a leaf that declares writes under a flag, and for no other: its help page gains a `Writes with <flag>:` line per flag, `Writes with --fix: board (replaces), decisions (appends)`, after its `Reads:` and `Writes:` lines in the order the flags were declared, and its description's `effects` gains `flags`, each flag's writes keyed by the flag, `{"--fix": [{"record": "board", "mode": "replaces"}]}`. The format's `version` stays `1`, as it does for a new key.

A leaf whose flag turns its run from a reader into a writer declares it: `effects: { reads: ['spec'], flags: { '--fix': [...replaces('board'), ...appends('decisions')] } }`. `writes` stays what every run writes. A key of `flags` is a flag of the leaf's own `args`, `--` and the key, in kebab case, of a value that is a boolean or may be absent (`fix: option('--fix')` is `--fix`, `dryRun` is `--dry-run`): a flag the leaf lacks, a leaf with no args, an option with a default and a record the program does not keep each fail to type-check, and a key that is no option of the leaf, a write under a flag with no mode and a record that is none of the program's are refused as the leaf is built, `fix declares writes under --fixed, which is none of its flags: --fix`.

`leavesTouching(description, record, 'writes')` counts a write under a flag as a write, so a leaf that writes a record only given a flag is answered beside one that always writes it. Its new fourth argument, a `WriteCondition`, tells them apart: `'always'` answers the leaves every run of which writes the record, `'flagged'` those that write it only under a flag, and `'any'`, the default, either. `help <word>` matches a record written under a flag, and the records a refused search lists include it.

`Effects` gains a second type parameter, the flags its `flags` may key, `never` by default: `Effects<R>` declares no flag's writes and is taken by any leaf as before, and `Effects<R, '--fix'>` names the flags. `effectsOf` answers `Effects<string, string>`. The package root exports `FlagOf<T>`, the flags of a leaf whose args parse `T`, `FlagWrites` and `WriteCondition`.
