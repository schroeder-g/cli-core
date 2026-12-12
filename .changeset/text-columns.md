---
'@four7/cli-core': minor
---

`widthOf` counts the columns a terminal draws text in, through `Bun.stringWidth`: a CJK character or an emoji takes two and a combining mark none. `padColumns(text, width)` pads a text to that many columns. `sizeRows`, `Row`, `Columns` and `Status` pad by it, so a list of names in Chinese or Japanese, or holding an emoji, lines up as an ASCII one does.
