import { verifyToken } from "@clerk/backend";
import {
  TokenVerificationError,
  TokenVerificationErrorReason,
} from "@clerk/backend/errors";
import {
  AuthHttpError,
  HTTP_INTERNAL_SERVER_ERROR,
  HTTP_SERVICE_UNAVAILABLE,
} from "../../shared/lib/http-error.ts";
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

function buildVerifyOptions(): VerifyOptions {
  const config = useRuntimeConfig();
  const authorizedParties = config.auth.authorizedParties;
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
  "check that NUXT_PUBLIC_SITE_URL (the source of the authorized parties) matches the site origin";
const JWT_KEY_HINT =
  "check that NUXT_CLERK_JWT_KEY is the public key of the Clerk instance that issued the token";
const CLOCK_HINT = "usually routine; persistent failures point at clock skew";

const REJECTION_HINTS: Readonly<
  Partial<Record<TokenVerificationErrorReason, string>>
> = {
  [TokenVerificationErrorReason.TokenInvalidAuthorizedParties]:
    AUTHORIZED_PARTIES_HINT,
  [TokenVerificationErrorReason.TokenInvalidSignature]: SECRET_KEY_HINT,
  [TokenVerificationErrorReason.TokenInvalidIssuer]: SECRET_KEY_HINT,
  [TokenVerificationErrorReason.TokenInvalidAlgorithm]: SECRET_KEY_HINT,
  [TokenVerificationErrorReason.JWKKidMismatch]: SECRET_KEY_HINT,
  [TokenVerificationErrorReason.TokenExpired]: CLOCK_HINT,
  [TokenVerificationErrorReason.TokenNotActiveYet]: CLOCK_HINT,
  [TokenVerificationErrorReason.TokenIatInTheFuture]: CLOCK_HINT,
};

const UNKNOWN_REJECTION_REASON = "unknown";
const KEY_REJECTION_REASONS: ReadonlySet<string> = new Set([
  TokenVerificationErrorReason.TokenInvalidSignature,
  TokenVerificationErrorReason.TokenInvalidAlgorithm,
  TokenVerificationErrorReason.JWKKidMismatch,
]);

const DEFAULT_REJECTION_HINT = "the token is malformed or failed verification";

const loggedRejectionReasons = new Set<string>();

// Logs the Clerk reason and a config hint, never the token or a key.
function hintFor(reason: string, usesJwtKey: boolean): string {
  if (usesJwtKey && KEY_REJECTION_REASONS.has(reason)) {
    return JWT_KEY_HINT;
  }
  return (
    REJECTION_HINTS[reason as TokenVerificationErrorReason] ??
    DEFAULT_REJECTION_HINT
  );
}

function logRejectionOnce(error: unknown, usesJwtKey: boolean): void {
  const reason =
    error instanceof TokenVerificationError
      ? error.reason
      : UNKNOWN_REJECTION_REASON;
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
    logRejectionOnce(error, usesJwtKey);
    return null;
  }
  throw unavailable(error);
}

async function verifyClaims(token: string): Promise<SessionClaims | null> {
  const options = buildVerifyOptions();
  const usesJwtKey = Boolean(options?.jwtKey);
  const claims = await verifyToken(token, options).catch((error: unknown) =>
    rejectedOrUnavailable(error, usesJwtKey),
  );
  return claims ? readSessionClaims(claims) : null;
}

/**
 * Verifies a Clerk session token. Returns `null` for a rejected credential. A
 * failure that is not the caller's fault is a 503, so an outage never looks
 * like a signed-out user; an empty secret key is a 500.
 */
export function verifySessionToken(
  token: string,
): Promise<SessionClaims | null> {
  return withNitroErrors(() => verifyClaims(token));
}
