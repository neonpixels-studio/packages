---
"@neon-pixels/nuxt-ui": minor
---

Add `appearance: false` to app config for an app that handles light and dark mode itself. The layer then adds no pre-paint script, never writes the `dark` class, `data-accent`, or the appearance storage keys, and `useAppearance()` and `defineAppearanceSync()` throw an error naming the option. Consent and the components keep working.
