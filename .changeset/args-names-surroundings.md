---
'@four7/cli-core': minor
---

A name list's source is handed the run's `Surroundings`: `nameList`'s `known` as `(around) => …`, `nameListAsync`'s as `(signal, around) => …` and `scopedNameList`'s as `(scope, signal, around) => …`, so a source reads the run's `around.cwd` and `around.env` rather than the process's; a source written without the parameter is still one. `nameList` reads its names once per run, not once per process, so a second run in the same process over another directory reads them again. `nameListAsync` reads its names once per completion request, every suggester of the request sharing the one read, and once per call in any other run, so the builder asks again as it completes; it waits no longer than the request's deadline, nor than its own `deadline`. Its source may answer an `Offer` for a name, `{ word, description }`, and the description is offered beside it as `offering` offers one, escaped onto one line.
