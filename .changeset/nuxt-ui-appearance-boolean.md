---
"@neon-pixels/nuxt-ui": patch
---

Typecheck the layer in an app that sets `appearance: false`. `isAppearanceOff` and `resolveAppearanceConfig` now accept the `boolean` Nuxt can infer from `defineAppConfig({ appearance: false })`, and `appearance: true` fails at run time with a message that names `appConfig.appearance`.
