---
'@four7/cli-core': minor
---

`/routes`, a new entry a run never loads: `routesOf({ entry, export })` imports the commands an entry module exports, `COMMANDS` by default, and every module under its directory but tests and `routes.gen.ts`, and answers `routes.gen.ts`'s text, a route per command in the commands' order, its loader importing the command from the one export that holds it, its description, aliases, footer and operand read from the command. Generating twice gives the same bytes. A command two modules export, a group or a top-level command no module exports, and a hand-written route that loads another command or describes it otherwise are refused; a command under a group that no module exports loads with its group, and is noted. `writeRoutes` writes the file unless it holds the routes already, and with `check` compares it alone, answering the first line that differs.
