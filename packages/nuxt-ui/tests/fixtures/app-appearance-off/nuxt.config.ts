import { resolve } from "node:path";

const SHARED_FIXTURE = resolve(import.meta.dirname, "../app/app");

// Reuses the components page and the token stylesheet of the main fixture, so
// the same browser tests run with appearance off.
export default defineNuxtConfig({
  extends: ["../../.."],
  css: [resolve(SHARED_FIXTURE, "assets/css/tokens.css")],
  nitro: { output: { publicDir: "dist" } },
  hooks: {
    "pages:extend"(pages) {
      pages.push({
        name: "components",
        path: "/components",
        file: resolve(SHARED_FIXTURE, "pages/components.vue"),
      });
    },
  },
});
