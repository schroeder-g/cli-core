---
'@four7/cli-core': minor
---

`/ui` gains a dialog and tabs. `Dialog` draws a `title`, its children and the `hints` of its keys in a frame, and `dialogKeys` is its key table: enter runs `onConfirm` and esc runs `onCancel`, hinted as `confirms` and `cancels` say and both kept on a narrow hint line. Each callback answers as a binding's `act` does, the screen's next state or `STOP` where the screen ends; annotate its parameter, or write `dialogKeys<Screen>`, to spread the table into a screen's own. `Tabs` draws a row of labels over the selected tab's body in `width` columns, a `Tab` being an `id`, a `label` and a `body`: the selected label is bold in the theme's accent and stays in view, `…` stands for the labels hidden on either side, and only the selected body is mounted, so a body's state is lost when its tab is left. `tabsKeys` is the table that moves the selection among `count` tabs with ← → and tab, wrapping at both ends; under two tabs it lists no key.
