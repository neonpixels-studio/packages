// The layer's real single-file components, for an app's unit tests that need
// the actual behavior (a `<dialog>`, focus handling) rather than the stand-ins
// from `@neon-pixels/nuxt-ui/testing`. Importing this entry needs a Vue
// compiler plugin; the `nuxt` preset of `@neon-pixels/vitest-preset` has one.
export { default as UiButton } from "../app/components/UiButton.vue";
export { default as UiConsentBanner } from "../app/components/UiConsentBanner.vue";
export { default as UiCookieSettingsLink } from "../app/components/UiCookieSettingsLink.vue";
export { default as UiField } from "../app/components/UiField.vue";
export { default as UiInput } from "../app/components/UiInput.vue";
export { default as UiModal } from "../app/components/UiModal.vue";
export { default as UiTextarea } from "../app/components/UiTextarea.vue";
