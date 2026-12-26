---
'@four7/cli-core': minor
---

`/ui` gains a dialog and tabs. `Dialog` draws a `title`, its children and the `hints` of its keys in a frame, and `dialogKeys` is its key table: enter runs `onConfirm` and esc runs `onCancel`, once for each write, hinted as `confirms` and `cancels` say. `Tabs` draws a row of labels over the selected tab's body in `width` columns, a `Tab` being an `id`, a `label` and a `body`: the selected label is bold in the theme's accent and stays in view, `…` stands for the labels hidden on either side, and only the selected body is mounted. `tabsKeys` is the table that moves the selection among `count` tabs with ← → and tab, wrapping at both ends.
