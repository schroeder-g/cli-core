---
'@four7/cli-core': minor
---

`picker(spec)`, in `/screen`, is a `Resolver` that picks a word left out. On a terminal it opens the pick view on stderr, on the alternate screen, over the words `spec.choices(ctx, signal)` answers, each a string or an `Offer` whose cells, or word and description, are its row; its title is the program and the run's words so far, `which <noun>` beside it, unless `title` and `sub` say otherwise. A pick resolves the word, completing the run, so it writes its completed line; esc resolves nothing, cancelling it. Off a terminal, on any stream, it refuses `which <noun>: a, b`, exit 2, the words with their hidden characters written out, and with no words to pick it refuses `which <noun>: none` on a terminal or off one. `keptBy(query, ctx, signal)` judges the query, a server's search say; the signal it and `choices` are asked under aborts once the pick ends.
