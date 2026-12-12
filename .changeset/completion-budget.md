---
'@four7/cli-core': minor
---

A completion request answers within one budget, 130 ms from its start by default, so a TAB never hangs the shell on a slow source. A program sets another in its spec, `completion: { budget }`, and a launcher that started before the program passes its own start as the run's `startedAt`, in ms since the epoch. Every suggester of the request shares its `Surroundings`, one deadline and one signal: a suggester still pending at the deadline offers nothing, what the root offered by then is kept, and none is asked once the deadline has passed. `around.shared(start)` starts `start` once per request however many suggesters ask, and `completion: { warm: [start] }` starts it as the request begins, before any lazy group loads, so a program that placed its server or fetched a token in an `AsyncLocalStorage` of its own around the run passes the function to `warm` and reads it through `around.shared` instead.
