// The layer's real composables, for an app's unit tests. They call Nuxt's
// auto-imported `useNuxtApp` (and `useAppConfig` for `useAppearance`), so stub
// those globals before importing this entry.
export { useAppearance } from "../app/composables/useAppearance.ts";
export { useConsent } from "../app/composables/useConsent.ts";
