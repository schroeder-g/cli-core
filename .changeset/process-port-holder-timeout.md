---
'@four7/cli-core': minor
---

`portHolder` takes a `timeoutMs`, so an `lsof` that hangs no longer hangs the program. An `lsof` still running at it fails as a missing one does, with `cannot tell whether port <port> is busy: lsof timed out after <n> s`.
