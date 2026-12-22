import { verifyToken } from "@clerk/backend";
import { TokenVerificationErrorReason } from "@clerk/backend/errors";
import { decodeJwt } from "@clerk/backend/jwt";
import {
  AuthHttpError,
  HTTP_INTERNAL_SERVER_ERROR,
  HTTP_SERVICE_UNAVAILABLE,
} from "../../shared/lib/http-error.ts";
import { isNativeOrigin } from "../../shared/lib/native-origins.ts";
import {
  isRejectedCredential,
  readSessionClaims,
  type SessionClaims,
} from "../../shared/lib/session-claims.ts";
import { withNitroErrors } from "../lib/http-errors.ts";

type VerifyOptions = Parameters<typeof verifyToken>[1];

// Names the variable, never its value.
function requireSecretKey(secretKey: string): string {
  if (!secretKey) {
    throw new AuthHttpError(
      HTTP_INTERNAL_SERVER_ERROR,
      "Clerk is not configured: set NUXT_CLERK_SECRET_KEY",
    );
  }
  return secretKey;
}

// Read before verification only to choose the options. The signature covers the
// payload, so a token that verifies has exactly the claims read here.
// The `sid` requirement keeps out other tokens the same instance signs, such as
// JWT template tokens, which `azp` would otherwise be the only thing to reject.
function isSessionTokenWithoutAuthorizedParty(token: string): boolean {
  try {
    const { payload } = decodeJwt(token);
    return (
      !("azp" in payload) &&
      typeof payload.sid === "string" &&
      payload.sid !== ""
    );
  } catch {
    return false;
  }
}

// Clerk's native mode issues tokens without `azp`, which any non-empty
// `authorizedParties` rejects. A token that has the claim, even an empty one,
// is always checked against the list.
function authorizedPartiesFor(
  token: string,
  requestOrigin: string | undefined,
): string[] {
  const { authorizedParties, nativeOrigins } = useRuntimeConfig().auth;
  if (
    isNativeOrigin(requestOrigin, nativeOrigins) &&
    isSessionTokenWithoutAuthorizedParty(token)
  ) {
    return [];
  }
  return authorizedParties;
}

function buildVerifyOptions(
  token: string,
  requestOrigin: string | undefined,
): VerifyOptions {
  const config = useRuntimeConfig();
  const authorizedParties = authorizedPartiesFor(token, requestOrigin);
  return {
    secretKey: requireSecretKey(config.clerk.secretKey),
    ...(authorizedParties.length > 0 ? { authorizedParties } : {}),
    ...(config.clerk.jwtKey ? { jwtKey: config.clerk.jwtKey } : {}),
  };
}

function unavailable(error: unknown): AuthHttpError {
  const reason = error instanceof Error ? error.message : "unknown error";
  console.error(`Clerk session verification is unavailable: ${reason}`);
  return new AuthHttpError(
    HTTP_SERVICE_UNAVAILABLE,
    "Authentication is temporarily unavailable",
  );
}

const SECRET_KEY_HINT =
  "check that NUXT_CLERK_SECRET_KEY belongs to the same Clerk instance that issued the token";
const AUTHORIZED_PARTIES_HINT =
  "check that NUXT_PUBLIC_SITE_URL (the source of the authorized parties) matches the site origin or, for a native app token without azp, that runtimeConfig.auth.nativeOrigins lists the exact request Origin";
const JWT_KEY_HINT =
  "check that NUXT_CLERK_JWT_KEY is the public key of the Clerk instance that issued the token";
const CLOCK_HINT = "usually routine; persistent failures point at clock skew";

const REJECTION_HINTS: Readonly<
  Partial<Record<TokenVerificationErrorReason, string>>
> = {
  [TokenVerificationErrorReason.TokenInvalidAuthorizedParties]:
    AUTHORIZED_PARTIES_HINT,
  [TokenVerificationErrorReason.TokenExpired]: CLOCK_HINT,
  [TokenVerificationErrorReason.TokenNotActiveYet]: CLOCK_HINT,
  [TokenVerificationErrorReason.TokenIatInTheFuture]: CLOCK_HINT,
};

const KEY_REJECTION_REASONS: ReadonlySet<TokenVerificationErrorReason> =
  new Set([
    TokenVerificationErrorReason.TokenInvalidSignature,
    TokenVerificationErrorReason.JWKKidMismatch,
  ]);

const DEFAULT_REJECTION_HINT = "the token is malformed or failed verification";

const loggedRejectionReasons = new Set<TokenVerificationErrorReason>();

function keyHint(usesJwtKey: boolean): string {
  return usesJwtKey ? JWT_KEY_HINT : SECRET_KEY_HINT;
}

function hintFor(
  reason: TokenVerificationErrorReason,
  usesJwtKey: boolean,
): string {
  if (KEY_REJECTION_REASONS.has(reason)) {
    return keyHint(usesJwtKey);
  }
  return REJECTION_HINTS[reason] ?? DEFAULT_REJECTION_HINT;
}

// Logs the Clerk reason and a config hint, never the token or a key.
function logRejectionOnce(
  reason: TokenVerificationErrorReason,
  usesJwtKey: boolean,
): void {
  if (loggedRejectionReasons.has(reason)) {
    return;
  }
  loggedRejectionReasons.add(reason);
  const hint = hintFor(reason, usesJwtKey);
  console.warn(
    `Clerk session token rejected (${reason}); ${hint}. Logged once per reason per process.`,
  );
}

// A rejected credential is `null`; anything else is an outage.
function rejectedOrUnavailable(error: unknown, usesJwtKey: boolean): null {
  if (isRejectedCredential(error)) {
    logRejectionOnce(error.reason, usesJwtKey);
    return null;
  }
  throw unavailable(error);
}

async function verifyClaims(
  token: string,
  requestOrigin: string | undefined,
): Promise<SessionClaims | null> {
  const options = buildVerifyOptions(token, requestOrigin);
  const usesJwtKey = Boolean(options.jwtKey);
  const claims = await verifyToken(token, options).catch((error: unknown) =>
    rejectedOrUnavailable(error, usesJwtKey),
  );
  return claims ? readSessionClaims(claims) : null;
}

/**
 * Verifies a Clerk session token. Returns `null` for a rejected credential. A
 * failure that is not the caller's fault is a 503, so an outage never looks
 * like a signed-out user; an empty secret key is a 500.
 *
 * Pass the request's `Origin` header to accept a token without `azp` from an
 * origin in `runtimeConfig.auth.nativeOrigins`. Without it such a token is
 * rejected whenever there are authorized parties.
 */
export function verifySessionToken(
  token: string,
  requestOrigin?: string,
): Promise<SessionClaims | null> {
  return withNitroErrors(() => verifyClaims(token, requestOrigin));
}
