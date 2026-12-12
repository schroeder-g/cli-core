---
'@four7/cli-core': minor
---

`PickView`, in `/ui`, is a screen to pick one row from, and `pickView`, in `/screen`, presents it, by name too, as a view every program's `present` knows. Each `PickRow` is a word and the cells it shows, in aligned columns under an optional header. Every printable key types into the query, q, j and k among them; ↑↓ move, enter picks, backspace deletes and esc cancels. `keptBy` judges a query into the words it keeps (`Kept`), keeping by default the rows whose word or a cell holds it, case aside; an answer is asked once per query, an enter before it arrives waits for it, and the rows shown stay until it does. A `Kept` whose words are null keeps them and says its notice, and a `keptBy` that throws says what it threw. The title, the cells, the notice and the query show their hidden characters written out, and a narrow terminal cuts the title at its edge and the hints by rank, enter and esc kept.
