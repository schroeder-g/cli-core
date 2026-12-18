---
'@four7/cli-core': minor
---

A kit carries the `session` and the `state` it was given to `cli`, and `kitContext(kit, root, options)` from `@four7/cli-core/testing` answers the context the kit's own session builds over `testContext(root, options)`, as a leaf of its program gets it, with no program run: the session is handed a run over the test context's streams, `env` and directory, whose state the kit's factory builds on its first read, and the config the kit's definition loads hermetically, over the options' `env` alone. A program that kept a copy of its session's context for its suites to build, outside any run, builds it with `kitContext` instead.
