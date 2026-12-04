import type { SessionAuthContext } from "../shared/types/auth.ts";

type SessionOverrides = Partial<Omit<SessionAuthContext, "method">>;

// An explicit `undefined` keeps the default instead of replacing it.
function definedFieldsOf(overrides: SessionOverrides): SessionOverrides {
  return Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined),
  );
}

/**
 * A valid session `AuthContext` for a test. Pass only the fields the test
 * cares about; `factorVerificationAges` defaults to `null` (never verified).
 */
export function buildSessionAuthContext(
  overrides: SessionOverrides = {},
): SessionAuthContext {
  return {
    userId: "user-1",
    providerId: "user_1",
    factorVerificationAges: null,
    ...definedFieldsOf(overrides),
    method: "session",
  };
}
