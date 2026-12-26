---
'@four7/cli-core': minor
---

`/ui` draws what a screen shows while it waits, and a numbered list. `Spinner` is a turning mark, every one on a screen at the same frame; `animate` is on by default, and with `animate={false}` it is the theme's `busy` glyph, still; under a screen reader it draws nothing. `LoadingState` is a spinner and its `label` on one row, cut at the edge, then the whole seconds of `elapsed`, given in milliseconds and moved on by the caller; `animate={false}` stills its spinner. `OrderedList` numbers its `items`, each an `OrderedItem`, the numbers right-aligned to the widest, and a list nested under an item counts from 1 again under that item's label.
