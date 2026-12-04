// Re-exports for an app's unit tests, so they reach the layer's server code by
// package name instead of a node_modules file path.
//
// The server utilities call Nitro's auto-imported globals (`createError`,
// `useRuntimeConfig`), so stub them before importing this entry (see the
// README).
export { requireAuth } from "../server/utils/requireAuth.ts";
export { assertRecentReverification } from "../server/utils/assertRecentReverification.ts";
export { verifySessionToken } from "../server/utils/verifySessionToken.ts";
export { buildSessionAuthContext } from "./auth-context.ts";
