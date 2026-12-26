---
'@four7/cli-core': minor
---

A scroll of `LogViewer` renders only the line that enters: every line already shown keeps its props and is not rendered again, which a test over 10 000 lines now holds. The width of the name column is worked out once for a set of names, not on every scroll. The screen's keys, layout and wording are unchanged, and it adds no export.
