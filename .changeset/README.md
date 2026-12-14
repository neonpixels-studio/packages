# Changesets

Every change to a published `@neon-pixels/*` package needs a changeset: run `pnpm changeset`, pick the packages you changed, and write a one-line summary for the package's users. Each package has its own version: only the packages a changeset names are released (plus any dependent whose range no longer covers the new version), so version numbers drift apart.

See "Releasing" in `CONTRIBUTING.md`.
