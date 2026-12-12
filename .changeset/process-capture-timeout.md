---
'@four7/cli-core': minor
---

`capture` and `captureOrFail` take a `timeoutMs`, so a tool that hangs no longer hangs the program. Past it the program is sent SIGTERM, then SIGKILL a second later, and the capture answers once it has gone, even while a process it started still holds its output open. A capture that was ended this way answers `timedOut: true` beside the signal's code, and `captureOrFail` fails with `<command> timed out after <n> s`.
