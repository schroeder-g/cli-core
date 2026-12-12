---
'@four7/cli-core': minor
---

`landing(commands, words)` says where words land among a program's commands: the command they reach, its `path` of command names with the operands left out, each operand group's operand on the way as a `LandedOperand` (its group's path, its metavar, the word typed for it, none when it was left out, and whether a `--` quoted it), and how many words were read, the walk stopping at the first word it cannot place. An argv reader's `landed(argv)` gives the words to walk, as `words` does but with each `--` kept beside the word it quotes. `commandAt` and `screenAt` walk through operands, so `commandAt(commands, ['spec', 'alpha', 'show'])` is `show`, `membersOf` lists an operand group's verbs and `isBuilt` judges one by them; a group's screen past an operand group does not open yet, and the run lists the group instead.
