---
'@four7/cli-core': patch
---

Printed text changes: a mistyped flag typed after a leaf's argument word gets its `Try:` line. `tk log entry --tsk T1` printed the error alone, where `tk log --tsk T1 entry` printed `Try: tk log --task T1 entry`; it now prints `Try: tk log entry --task T1`, the argument kept where it was typed, and the JSON's `try` holds the same line. The flag is spelled from the leaf's own flags and the globals, as one typed before the argument is. Nothing changes for a leaf that takes no word, where the word is what was refused, or past a `--`, where a dash-led word is no flag. The line is printed only where the leaf would read it: a run with a word more than the leaf takes, `tk log entry stray --tsk T1`, or with the flag it would spell left without its value, prints no `Try:` line, as before.
