---
'@four7/cli-core': minor
---

Printed text changes for a program in a workspace: `sourceVersion` gives a workspace package below its checkout's root the checkout's commit, where it answered the bare version. A package is its checkout's own where three things hold: the `package.json` at the checkout's root names the package's directory among its `workspaces`, as a list or as an object's `packages`, by path or by pattern and by no negated one; the checkout tracks the package's `package.json`; and no `node_modules` lies between the checkout's root and it. Its version is then `1.4.0+abc1234`, and `1.4.0+abc1234.dirty` where the checkout's tree holds an uncommitted change anywhere, not under the package alone. `--version` of a program that declares `version: () => sourceVersion(import.meta.url)` from a workspace member prints the commit from this release on.

Still the bare version, never the commit of the repository around it: a package copied into a checkout and committed there, which no `workspaces` entry names; a package under a `node_modules` directory at any depth, whether or not the host tracks it; a workspace package the checkout does not track, an ignored or a not yet added one; a workspace declared only in a `pnpm-workspace.yaml`, which is not read; a package above a checkout's root; and a checkout with no commit.
