---
'@four7/cli-core': patch
---

`ChecklistView` fits its hint line to the terminal: on a narrow one it keeps Enter's and q's hints and cuts the others from the end with `…`, where the line used to be cut at the edge and lose q first.
