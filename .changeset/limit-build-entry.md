---
"@neon-pixels/nuxt-base": minor
---

The `./build` entry now exports only the documented helpers plus `buildCspHeaders`; the internal values `assertNoUnsafeScriptSources`, `RETIRED_ENVIRONMENT_NAMES`, `SCRUB_PATTERNS_ENVIRONMENT_NAME`, `SCRUB_PATTERNS_KEY`, `parseScrubPatterns`, and `serializeScrubPatterns` are no longer exported. No documented export changed.
