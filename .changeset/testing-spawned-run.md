---
'@four7/cli-core': minor
---

`/testing`'s `runSpawned(argv, { cwd, env, stdin })` runs a program as a process of its own and answers its `Run`, the same `{ code, stdout, stderr }` `runCaptured` answers, once every process it started has ended, one it left running apart from its streams included. It waits on a descriptor each descendant inherits, so it never sleeps; a process started by a program that closes its descriptors past stderr as it spawns, as Bun's spawn does, is waited out only while it holds stdout or stderr. A signal that ended the run answers 128 and the signal's number, as a shell reports it.
