---
"@neon-pixels/scripts": minor
---

`np-sync-templates` keeps a repository's own npm Dependabot groups and `ignore` entries placed inside the new `repo-groups` and `repo-ignores` sections of `.github/dependabot.yml`; entries outside them are still overwritten, so run `--check` and move existing ones into the sections before syncing (`github-actions` groups and ignores are still overwritten). The `vitepress` template now groups `@vitest/*` with `vitest`.
