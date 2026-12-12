// The public surface of `@neon-pixels/nuxt-auth/build`. Everything else under
// `shared/` is internal and may change in any release.
export {
  isApiPath,
  normalizeRequestPath,
  parseBearerToken,
  type NormalizedRequestPath,
} from "./lib/bearer.ts";
export {
  ACCOUNT_DELETED_CODE,
  REVERIFICATION_REQUIRED_CODE,
  SIGNUPS_DISABLED_CODE,
  isRecentlyVerified,
} from "./lib/reverification.ts";
export {
  buildAuthRuntimeConfig,
  type AuthRuntimeConfig,
  type EnvironmentRecord,
} from "./lib/runtime-config.ts";
export {
  REJECTED_CREDENTIAL_REASONS,
  parseFactorVerificationAges,
  type FactorVerificationAges,
} from "./lib/session-claims.ts";
export {
  createUserCache,
  type UserCache,
  type UserCacheOptions,
} from "./lib/user-cache.ts";
export {
  createUserResolver,
  type UserResolver,
  type UserResolverDependencies,
} from "./lib/user-resolution.ts";
export type {
  AuthContext,
  AuthErrorDetails,
  AuthUserRecord,
  AuthUsersStore,
  OtherAuthContext,
  OtherBearerResult,
  SessionAuthContext,
} from "./types/auth.ts";
export {
  hasClerkQueryParameter,
  queryOf,
  shouldDeferClerk,
} from "./lib/clerk-deferral.ts";
export {
  LOGIN_PATH,
  RETURN_TO_QUERY_PARAM,
  buildLoginPath,
  getSafeReturnPath,
} from "./lib/return-path.ts";
export {
  SESSION_TOKEN_TIMEOUT_MS,
  createSessionTokenFetch,
  type SessionTokenGetter,
} from "./lib/session-token.ts";
export {
  ReverificationCancelledError,
  createWithReverification,
  isReverificationRequired,
  type ReverificationDependencies,
} from "./lib/reverification-client.ts";
export { isClerkWebhookRequest } from "./lib/webhook.ts";
export type { ClerkWebhookPayload } from "./types/webhook.d.ts";
