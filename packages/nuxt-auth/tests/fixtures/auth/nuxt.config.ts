// The values an adopting app would set come from the environment the test builds with.
export default defineNuxtConfig({
  extends: ["../../.."],
  nitro: { output: { publicDir: "dist" } },
  // An app's own preflight max age, which the layer has to keep.
  routeRules: {
    "/api/forget": { headers: { "access-control-max-age": "60" } },
  },
  // The one page that skips Clerk for a signed-out visitor.
  runtimeConfig: {
    // The `*` entry is a misconfiguration the layer must never echo.
    auth: { nativeOrigins: ["capacitor://localhost", "*"] },
    public: { auth: { deferredPaths: ["/deferred"] } },
  },
});
