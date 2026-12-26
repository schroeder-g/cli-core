---
'@four7/cli-core': minor
---

`/ui` gains a select and a multi-select, both on the key table, so their keys reach a screen's hint line and `?` list. A `SelectOption` is a `value`, a `label`, and optionally a `description` and `disabled`.

`Select({ options, state, height, width })` draws one option a row, the pointed one under the theme's pointer and a disabled one dim, and `MultiSelect`, with the same props, marks each chosen option as well. More options than `height` rows scroll in a `ScrollBox`, the pointed option kept in view. Neither holds state: a screen holds a `Selecting`, which `selecting(options, height)` opens on the first option that is not disabled, or a `MultiSelecting`, which `multiSelecting(options, height, chosen)` opens with `chosen` already chosen.

`selectKeys(options, { onPick, onCancel, height })` is the select's key table: ↑↓, PgUp and PgDn, `g` and `G` move the pointer, never onto a disabled option nor past either end, enter answers the pointed option's value through `onPick`, and esc cancels. It answers once, then lists no key; over options that are all disabled it points at none and lists esc alone. `multiSelectKeys(options, { least, most, onSubmit, onCancel, onRefused, height })` adds space, which toggles the pointed option, and its enter answers the chosen values in the options' order through `onSubmit`. A toggle that would choose more than `most`, and an enter over fewer than `least`, change nothing and hand `onRefused` the words for the screen's notice. `SelectKeys` and `MultiSelectKeys` type the two option bags.
