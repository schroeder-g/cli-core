---
'@four7/cli-core': patch
---

Help on a leaf past an operand group reads the words around the leaf as Optique's help reads them with no operand group above it, so a word the leaf takes no argument for is refused. `pr help spec x task T1 claim nosuch` and `pr spec x task T1 claim nosuch --help` now print the leaf's usage, then `` Error: Unexpected option or subcommand: `nosuch`. ``, and exit 2, as `pr help dev claim nosuch` does; they printed `claim`'s page and exited 0. The help command also refuses an option the leaf does not take, `pr help spec x task T1 claim --nope`, and a word past the leaf's positional, `pr help spec x find one two`, where both printed the page. A word the leaf takes as its positional, `pr help spec x find one`, still prints the page, and so does any word after a help flag, and one before it past a positional, `pr spec x find one two --help`, as Optique's own help does. A suite that pins the page for such a run should re-read it.
