---
'@four7/cli-core': minor
---

A scroll of `LogViewer` already rendered only the line that enters, and a test over 10 000 lines now holds it to that. It holds while `rules` is the same array on each render: a program that builds its rules inline, in a component that renders on the key that scrolls, paints and renders every shown line again, so keep the array of `logRules` outside the render. The name strip is no longer rendered again on a scroll, and the width of the name column is worked out once for a set of names. The screen's keys, layout and wording are unchanged, and it adds no export.
