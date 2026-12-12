---
'@four7/cli-core': patch
---

A help page whose path crosses an operand group keeps each operand an ancestor group reads after that group's name, `spec [SPEC] task [flags] [TASK] COMMAND [ARG...]`, where Optique's page dropped it, and the same usage opens a usage error and the page a group named alone prints. The operand is listed under a section of its own, `Operand:`, after the commands, and on its group's page alone: a page past its verbs, `spec alpha task -h`, lists no ancestor's operand. Help past an operand, `spec alpha task -h`, `spec -- odd task --help` or `help spec alpha task`, prints that page without parsing any operand's word, so a source behind an operand is never asked; a word that names nothing past an operand, `help spec alpha frob`, prints the usage of the last place it reached and Optique's error, exit 2. Every page whose path crosses no operand group is Optique's, as it was.
