import type { SessionAuthContext } from "../shared/types/auth.ts";

/**
 * A valid session `AuthContext` for a test. Pass only the fields the test
 * cares about; `factorVerificationAges` defaults to `null` (never verified).
 */
export function buildSessionAuthContext(
  overrides: Partial<SessionAuthContext> = {},
): SessionAuthContext {
  return {
    userId: "user-1",
    providerId: "user_1",
    method: "session",
    factorVerificationAges: null,
    ...overrides,
  };
}
