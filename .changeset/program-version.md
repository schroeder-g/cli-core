---
'@four7/cli-core': minor
---

Printed text changes: `--version` as a root option, before any command word and any `--`, prints the version a program declares, or is refused with `error: <program> declares no version`, exit 2, where it printed Optique's usage error for an unknown option.

`ProgramSpec.version` is a function answering a `VersionReport`, an object holding `version` and any further fact as a string or a boolean, or a promise of one. `<program> --version` prints one `key: value` line per fact, `version` first and the rest in the object's order, and exits 0; a fact left `undefined` prints no line. Where the program declares `--json` and it stands among the root options, the object is printed on one line instead, its keys in the object's own order; a program that declares no `--json` prints the lines. It is answered ahead of the session, the context and the config: no session is built, no root located and no config file read. `-q` and `-v` beside it set the log level of that run, and `--config FILE` and `--dry-run` are read by nothing.

A root `--version` wins over everything else on the line: `--help` on either side of it, an option the program does not know (`<program> --version --bogus` prints the version, exit 0) and every word after it (`<program> --version task` runs no `task`). `--json` and the log flags are read only ahead of the first command word, as `--version` is.

A program that declares no `version` and has a top-level `version` command adds `Try: <program> version` to the refusal. Under a declared `--json` the refusal is its JSON document, as any refusal's. A `Refusal` the function throws is reported as any refusal; another error, or a report whose `version` is no string, exits 1 with a message on stderr.

`--version` past a command word (`<program> task --version`) or past a `--` is the command's own to take or refuse, as before. No help page, `help --json` or completion lists the flag.

`/git` exports `sourceVersion(url)` and `SourceVersion`, `{ name, version }`. Given a module's `import.meta.url`, or its path or directory, it answers the `name` of the nearest `package.json` up from the module and its source version, one string in semver's build-metadata form:

- `1.4.0`, the package's version alone, for a package with no checkout of its own;
- `1.4.0+abc1234`, the version, a `+` and the short HEAD commit as `git rev-parse --short` prints it, from the package's own checkout;
- `1.4.0+abc1234.dirty` where `git status --porcelain` lists anything there, an untracked file included.

A version that already carries build metadata takes the commit after a `.`, never a second `+`: `1.4.0+x` answers `1.4.0+x.abc1234` and `1.4.0+x.abc1234.dirty`.

A checkout is the package's own only when its root holds that `package.json`. A package under another repository's `node_modules`, a workspace member below a checkout's root and a `package.json` above a checkout all answer the version alone, as does a checkout with no commit, one another user owns, and an entry named `.git` that git does not take for that root's own. Where git answers the commit and not the tree's state, the commit stands with no `.dirty`.

git runs in that root with the variables a hook exports (`GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE` and their kin) unset, with `GIT_OPTIONAL_LOCKS=0` so the status writes nothing, and for at most five seconds a call. `sourceVersion` throws a `Refusal` where no `package.json` encloses the module, or where the file cannot be read, is not JSON or holds no string `name` and `version`. Its answer is a `VersionReport`, so `version: () => sourceVersion(import.meta.url)` makes `--version` print `version: 1.4.0+abc1234.dirty`, then `name: <package>`.
