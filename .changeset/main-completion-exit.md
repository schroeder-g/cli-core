---
'@four7/cli-core': patch
---

`runMain` ends a completion request's process once what it wrote has drained. A source that ignored its signal, a fetch to a server that accepted the connection and never answered, used to hold the process open after the answer, so the shell waited on it however soon the budget had passed.
