// The layer's real composables, for an app's unit tests. They call Nuxt's
// auto-imported `useNuxtApp` (and `useAppConfig` for `useAppearance`), so stub
// those globals with `vi.stubGlobal` before calling one (they are read at call
// time, not at import).
export { useAppearance } from "../app/composables/useAppearance.ts";
export { useConsent } from "../app/composables/useConsent.ts";
