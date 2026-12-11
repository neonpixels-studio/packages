---
"@neon-pixels/nuxt-base": minor
---

Breaking: the `./build` entry now exports only the documented helpers (now including `buildCspHeaders`). These internal values `assertNoUnsafeScriptSources`, `RETIRED_ENVIRONMENT_NAMES`, `SCRUB_PATTERNS_ENVIRONMENT_NAME`, `SCRUB_PATTERNS_KEY`, `parseScrubPatterns`, and `serializeScrubPatterns` are no longer exported. No documented export changed.
