---
'@four7/cli-core': patch
---

`holdPort().release()` ends every connection the held port accepted before it closes, so it resolves after a client aborted a request to the port and left its socket open, as Bun's `fetch` does.
