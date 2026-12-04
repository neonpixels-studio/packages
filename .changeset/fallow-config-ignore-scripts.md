---
"@neon-pixels/fallow-config": patch
---

Treat `@neon-pixels/scripts` as used: it is run only from GitHub workflows, so fallow no longer reports it as an unused devDependency or removes it with `fallow fix`.
