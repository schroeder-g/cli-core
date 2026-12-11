---
'@four7/cli-core': minor
---

`/testing`'s `stubTools` keeps chosen tools of the machine's in reach, takes a stub away, and passes a call through. `stubs.only(['git'])` puts the stubs alone on PATH, then the machine's `git`, so every other tool is out of reach; `stubs.unstub(name)` takes a stub away for the current test, which under `only` makes the tool missing; and a stub's body can run `real "$@"`, the machine's tool of the stub's name, so a stub logs a call and passes it on, every call or only those its body does not answer itself.
