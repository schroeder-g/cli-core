---
'@four7/cli-core': minor
---

`absent: 'editor'` judges the terminal as `interactive` does: a text left out is refused at the parse unless stdin, stdout and stderr are all terminals, so a run whose stderr alone is piped, `nt note 2> log`, is now refused there where it opened the editor. A parse outside a program run, `parse(object({ note: textOption('--note', options) }), [])` say, judges the process's own streams in place of leaving the terminal to the read, so a program that wrapped `textOption` in `withDefault` to judge the process's terminal at the parse writes `absent: 'editor'` alone, and a test that parses an absent text outside a run to read it later writes `absent: 'when-read'`.
