---
'@four7/cli-core': minor
---

`pickedArgument(source, options)`, in `/args`, is a positional that TAB completes from `source` and that, left out, is picked from the same source on a terminal before its leaf plans: a `resolvedArgument` over `choiceWord(source)` whose resolver is a `picker` with the options' `noun`, `header`, `align`, `keptBy`, `title` and `sub`. The picker asks the source in the run's environment and directory, with no deadline, an empty prefix and a signal that aborts once the pick ends. Help shows `[METAVAR]` and `[picked, on a terminal]`; a pick writes the completed line, esc ends the run with exit 0 and nothing printed, and off a terminal the run refuses `which <noun>: a, b`, exit 2. `/args` loads the picker but not its view, so a run that picks nothing loads no Ink or React.
