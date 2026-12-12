import { describe, expect, it } from "vitest";
import * as buildEntry from "@neon-pixels/nuxt-auth/build";
import type * as Build from "@neon-pixels/nuxt-auth/build";

// Checked by `pnpm typecheck`: it stops compiling when a public type goes away.
export type PublicTypes = [
  Build.AuthContext,
  Build.AuthErrorDetails,
  Build.AuthRuntimeConfig,
  Build.AuthUserRecord,
  Build.AuthUsersStore,
  Build.ClerkWebhookPayload,
  Build.EnvironmentRecord,
  Build.FactorVerificationAges,
  Build.NormalizedRequestPath,
  Build.OtherAuthContext,
  Build.OtherBearerResult,
  Build.ReverificationDependencies,
  Build.SessionAuthContext,
  Build.SessionTokenGetter,
  Build.UserCache<string>,
  Build.UserCacheOptions,
  Build.UserResolver,
  Build.UserResolverDependencies,
];

const PUBLIC_VALUES = [
  "ACCOUNT_DELETED_CODE",
  "LOGIN_PATH",
  "REJECTED_CREDENTIAL_REASONS",
  "RETURN_TO_QUERY_PARAM",
  "REVERIFICATION_REQUIRED_CODE",
  "ReverificationCancelledError",
  "SESSION_TOKEN_TIMEOUT_MS",
  "SIGNUPS_DISABLED_CODE",
  "buildAuthRuntimeConfig",
  "buildLoginPath",
  "createSessionTokenFetch",
  "createUserCache",
  "createUserResolver",
  "createWithReverification",
  "getSafeReturnPath",
  "hasClerkQueryParameter",
  "isApiPath",
  "isClerkWebhookRequest",
  "isRecentlyVerified",
  "isReverificationRequired",
  "normalizeRequestPath",
  "parseBearerToken",
  "parseFactorVerificationAges",
  "queryOf",
  "shouldDeferClerk",
];

describe("the ./build entry", () => {
  it("exports exactly the public values", () => {
    expect(Object.keys(buildEntry).sort()).toEqual([...PUBLIC_VALUES].sort());
  });
});
