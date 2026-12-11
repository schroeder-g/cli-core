---
'@four7/cli-core': minor
---

Every screen of cli-core acts on each key of a run sent in one write, as a script or an agent driving the terminal through tmux sends them, as if pressed one at a time: `jjq` moves twice and quits, a carriage return in the run is Enter, and `?q` opens the key list and closes it again. Ink hands `useInput` such a run as one event; `pressesOf` from `/ui` splits it into the keys pressed, each with the `Key` Ink gives that key alone, so a program's own screen can do the same. `useScreen` and `useChecklistScreen` hand `onKey` the row the cursor is on as the keys before it left it, `useHelp` and `useChecklist` read what the key before left, and `useChecklist`'s `checked` is the set as the last toggle left it.
