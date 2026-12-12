---
'@four7/cli-core': minor
---

`/testing` builds the streams a terminal test needs: `terminalStreams({ piped, size })` answers stdin, stdout and stderr on a terminal a screen can use, `size` in cells, but for the streams `piped` names, which are off it, stdin ended and an output captured, every output keeping what it was written. `refusedOffTerminal(act, ...texts)` runs `act` over each stream alone off a terminal, in the order `OFF_TERMINAL` holds, and fails unless every run refuses with a message holding each text, naming the stream where one did not; it answers the refusals. `runCaptured` and `startCaptured` take `piped` beside `tty`, the streams kept off the terminal under it. A program that kept its own matrix of piped and raw-mode streams to prove a screen refuses off a terminal calls `refusedOffTerminal` instead.
