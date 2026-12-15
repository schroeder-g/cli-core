---
'@four7/cli-core': minor
---

Printed text changes: `--version` as a root option, before any command word and any `--`, prints the version a program declares, or is refused with `error: <program> declares no version`, exit 2, where it printed Optique's usage error for an unknown option.

`ProgramSpec.version` is a function answering a `VersionReport`, an object holding `version` and any further fact as a string or a boolean, or a promise of one. `<program> --version` prints one `key: value` line per fact, `version` first and the rest in the object's order, and exits 0; with `--json`, declared by the program or not, it prints the object on one line. It is answered ahead of the session, the context and the config: no session is built, no root located and no config file read, and the other globals beside it (`--config FILE`, `-v`, `--dry-run`) are set aside. A `Refusal` the function throws is reported as any refusal, and another error exits 1 with its message on stderr.

`--version` past a command word (`<program> task --version`) or past a `--` is the command's own to take or refuse, as before. No help page lists the flag.

`/git` exports `sourceVersion(url)` and `SourceVersion`. Given a module's `import.meta.url` it answers the `name` and `version` of the nearest `package.json` up from the module and, where a git checkout encloses the module, the checkout's `root`, its HEAD `commit` in full and `dirty`, true when `git status --porcelain` lists anything. The checkout is whichever encloses the module, so a package installed under `node_modules` inside another repository answers that repository's root, commit and state. Outside a checkout it answers the name and version alone, and a fact git cannot answer, such as the commit of a repository with none, is left out. It throws a `Refusal` where no `package.json` encloses the module or the file holds no `name` or `version`. Its answer spreads into a `VersionReport`: `version: () => sourceVersion(import.meta.url)`.
