---
'@four7/cli-core': minor
---

`/ui` adds `logRules(marker)`, the log colouring of `LOG_RULES` with the lines of a program's own run marker standing out in place of the default `▶` form. A program whose marker has no glyph passes `rules={logRules(marker)}` to `LogViewer`, and its runs' marker lines show bold as the default form's do.
