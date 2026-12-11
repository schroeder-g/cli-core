---
'@four7/cli-core': patch
---

`shellWord`, and so `shellLine` and every step a dry run prints, quotes a word that starts with `=`, which zsh would expand to a command's path, and writes a word holding any character `visibleText` writes out in `$'…'`: a C1 control, a bidi override or a zero-width character shows as the bytes of its UTF-8, `\xNN` each, which bash 3.2, current bash and zsh all read back to the same word. An emoji's own joiners and selectors stay as they are.
