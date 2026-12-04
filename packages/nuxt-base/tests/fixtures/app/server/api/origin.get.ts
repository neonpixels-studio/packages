import { isSecureOrigin } from "@neon-pixels/nuxt-base/build";

export default defineEventHandler(() => ({
  secure: isSecureOrigin("https://build-entry.invalid"),
}));
