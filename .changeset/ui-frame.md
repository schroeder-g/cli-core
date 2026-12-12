---
'@four7/cli-core': minor
---

A screen draws within the terminal's height through `Frame` from `/ui`, in place of counting the rows its own chrome takes: `Frame` lays out the `title` and its `sub`, an optional one-row `bar` such as a `QueryLine`, the body, a `notice` row kept whether or not it says anything, so the hints hold still, and the `hints`, each but the body one row and cut at the edge, with a gap between them on a terminal 14 rows tall or more. Its child is a function handed the rows the rest leaves the body, the terminal's height less the line the cursor rests on, the title, the notice, the hints, the bar and the gaps, which a `PointedWindow` takes as its `height`. While `help` holds the `?` list's hints, the frame draws that list in place of the body.
