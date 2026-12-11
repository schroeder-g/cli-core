---
'@four7/cli-core': minor
---

`visibleText`, which cli-core's own log line passes a message through, writes out every character a terminal acts on or does not show, not only the C0 controls: a C1 control such as the 8-bit CSI, a bidi override or isolate, a zero-width or other format character, a line or paragraph separator, a lone surrogate, and a default-ignorable character such as a variation selector or a tag. A C0 control or DEL still reads `\xNN`; any other reads `\u{NNNN}`, its code point in hex. An emoji keeps the joiners, selectors and tags it is drawn with. `escapeHidden(text, escape, keep)` finds the same characters and writes each by the escape a program gives it.
