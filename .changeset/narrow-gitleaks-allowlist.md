---
"@neon-pixels/scripts": minor
---

Narrow the synced `.gitleaks.toml` allowlist. This is breaking for consumers: sample and example files (`.env.sample`, `.env.example`, `*.example`) are now scanned, and only placeholder-looking values are exempt there, and fixture directories are exempt only under a test root (`test/`, `tests/`, `__tests__/`, `e2e/`, `spec/`, `.vitepress/tests/`). After updating, run `np-sync-templates`, run the gitleaks scan, and add a `repo-allowlists` entry (with `targetRules`, an exact path, and a regex for the value) for each synthetic value it now reports. The `postgres-connection-string-with-credentials` rule now reports only the password as the secret, so a `regexes` entry for that rule must match the password, not the URL, unless it sets `regexTarget = "match"`.
