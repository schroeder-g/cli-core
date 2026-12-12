---
'@four7/cli-core': minor
---

`/args` takes a text as a positional with `textArgument({ metavar, description, absent, words, suffix })`: one word, or with `words: 'rest'` the rest of the words joined by spaces, words after `--` included, and `-` alone reading stdin under the same one-reader guard as a text option, so `note --text - -` refuses its second reader with `only one text may read stdin: NOTE - is the second`. Its value is the same `TextReader`, trimmed, an empty text refused, and `absent` works as a text option's: left out, it opens the editor on a file named for the metavar, refuses off a terminal with `NOTE is needed off a terminal: the text, or - to read it from stdin`, at the parse under `'editor'`, and under `'required'` is Optique's `Missing required argument.` A program that read a `-` among its own `multiple(argument(...))` words to take a text from stdin writes `textArgument({ ..., words: 'rest' })` instead.
