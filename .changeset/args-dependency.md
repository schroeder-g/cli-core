---
'@four7/cli-core': minor
---

`/args` re-exports Optique's dependency module, so a program declares an option whose values hang on another's (`dependency`, `deriveSync`, `deriveAsync`, `deriveFrom`) and names its types (`DependencySource`, `DerivedValueParser`) from `/args` alone, without a dependency of its own on `@optique/core`.
