---
'@four7/cli-core': patch
---

`runMain` ends quietly with 0 when its stdout is a socket whose reader closes early, as it is under Bun's or Node's spawn. On macOS that write can fail with ENOTCONN rather than EPIPE, and Bun 1.3 reports it so; the program used to print the error and hang.
