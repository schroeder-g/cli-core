---
'@four7/cli-core': minor
---

A config's file can be named by a variable: `<envPrefix>CONFIG`, `NT_CONFIG` for a prefix of `NT_`, names the file a load reads when `--config` names none, before the default locations, and an absent file it names is refused as one `--config` names is; an empty one names nothing. `defineConfig` answers two more members: `fileOf(path, env)`, the file a load of `path` under `env` reads, whether or not it exists, and `loadVariables(env)`, the variables laid over the defaults and validated with no file read, which a program reaches for when the file is what failed.
