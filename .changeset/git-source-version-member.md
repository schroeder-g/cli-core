---
'@four7/cli-core': minor
---

Printed text changes for a program in a workspace: `sourceVersion` gives a package below its checkout's root the checkout's commit, where it answered the bare version. A package whose `package.json` the enclosing checkout tracks, with no `node_modules` between the checkout's root and it, is that checkout's own source, so its version is `1.4.0+abc1234`, and `1.4.0+abc1234.dirty` where the checkout's tree holds an uncommitted change anywhere, not under the package alone. `--version` of a program that declares `version: () => sourceVersion(import.meta.url)` from a workspace member prints the commit from this release on.

Still the bare version: a package under a `node_modules` directory at any depth, whether or not the host tracks it; a package below a checkout that does not track its `package.json`, an ignored or a not yet added one; a package above a checkout's root; and a checkout with no commit.
