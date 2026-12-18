---
"@neon-pixels/scripts": minor
---

`np-sync-templates --stack nuxt` now writes a Dependabot config that groups `vitest` with `@vitest/*` and `pinia` with `@pinia/nuxt` (with security-update twins), so coupled peer bumps arrive in one pull request.

A Nuxt repository that already defines a group named `vitest` or `pinia` (or one that claims those packages) in its `repo-groups` section must remove it before syncing: a second group with the same name is invalid YAML.
