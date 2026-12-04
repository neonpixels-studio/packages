// Re-exports for an app's unit tests, so they reach the layer's server code by
// package name instead of a node_modules file path.
//
// Both modules call Nuxt's auto-imported globals, so stub them first (see the
// README). `cspNonce` calls `defineNitroPlugin` as soon as it is imported, so
// import this entry dynamically after the stubs are in place.
export { useSiteUrl } from "../server/utils/useSiteUrl.ts";
export { default as cspNonce } from "../server/plugins/cspNonce.ts";
