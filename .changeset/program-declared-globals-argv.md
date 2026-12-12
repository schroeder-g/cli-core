---
'@four7/cli-core': minor
---

The globals a program declares are read as the root's own before the parse, as `-q` is. `prog --yes dev` on a terminal opens the group's screen, and `prog --json` alone prints the root usage off a terminal and opens the builder on one, where each was refused as an unknown option. `argvReader` and `isGlobal` take the declared globals as a second argument, and `DeclaredGlobals`, `JSON_OPTION` and `YES_OPTION` are exported beside the other root options.
