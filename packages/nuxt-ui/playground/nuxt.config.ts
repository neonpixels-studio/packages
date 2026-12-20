// A preview app for the layer's components. Not published: the package's
// `files` list does not include this directory.
export default defineNuxtConfig({
  extends: [".."],
  css: ["~/assets/css/tokens.css"],
  devtools: { enabled: false },
});
