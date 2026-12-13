---
"@neon-pixels/scripts": minor
---

The synced `.husky/pre-push` hook now runs `lint:ci` on every stack (falling back to `lint` when the repository has no `lint:ci` script or `origin/$BASE_BRANCH` is missing), honors `BASE_BRANCH` (default `main`), and the nuxt hook runs `nuxt prepare` with `NODE_ENV=development`. Run `np-sync-templates` after updating to pick up the new hook.
