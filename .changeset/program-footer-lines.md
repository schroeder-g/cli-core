---
'@four7/cli-core': minor
---

A leaf's and a group's `footer` may be an array of lines, which its help page keeps as they are laid out: each on a line of its own, its leading spaces kept and an empty one a blank line, where a string is prose whose line breaks fold. A program that laid a footer out in lines by wrapping the leaf's parser to answer its own `footer` passes the lines instead.
