---
'@four7/cli-core': minor
---

Four atoms join `/ui`, each drawing one row. `Divider` is a line `width` columns wide, of `─` or `char`, with `title` centred on it, cut with `…` where it is wider than the line. `ProgressBar` fills `ratio` of its `width` cells, rounded down, a ratio outside 0 to 1 clamped. `Byline` joins `parts` with the theme's separator, dim, cut at `width` or at the edge. `ListItem` draws one option of a list: `label`, a dim `description`, the pointer, its colour and bold when `pointed`, the `done` glyph when `selected`, dim when `disabled`, cut at `width` or at the edge. It keeps the pointer's cells either way, and the glyph's whenever `selected` is given, so a list that selects passes `selected={false}` on its other rows. Each atom holds its one row in a short column, and a given width beside its siblings, up to its parent's; a hidden character in its text, a newline say, is escaped.
