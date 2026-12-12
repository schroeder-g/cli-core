---
'@four7/cli-core': minor
---

`/testing` has a `seeking` step beside `shown`, `drawn`, `again` and `matching`: it presses a key once each new frame until the screen matches a pattern, then sends its own key, so a test walks a list to a row by its name rather than by its place. A `Step` can carry a `press` of its own, the key `drive` types while the screen does not satisfy the step yet.
