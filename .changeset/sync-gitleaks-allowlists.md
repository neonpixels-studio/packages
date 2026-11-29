---
"@neon-pixels/scripts": minor
---

`np-sync-templates` now writes `.gitleaks.toml` with `[[allowlists]]` instead of the deprecated `[allowlist]` table, and the `allowlist` section is replaced by `repo-allowlists`, which holds whole `[[allowlists]]` entries so an entry can be limited to one rule and one path. If your `.gitleaks.toml` has lines in the old `allowlist` section, the sync stops and tells you to move them into a `[[allowlists]]` entry in `repo-allowlists` (see the README); an empty old section is replaced automatically.
