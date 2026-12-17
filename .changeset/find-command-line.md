---
'@four7/cli-core': minor
---

`findCommandLine(name)`, from the package root, answers the line that points to a program's help search, `Find a command: <name> help <word>`, with `<word>` written so: the line a help page that lists commands closes on and a usage error ends on. A command that writes the pointer itself, after a search of its own that found nothing say, prints what cli-core prints and spells no copy of it. No printed text changes.
