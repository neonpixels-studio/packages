import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isClerkWebhookRequest,
  type AuthErrorDetails,
  type ClerkWebhookPayload,
} from "@neon-pixels/nuxt-auth/build";
import { stubNitro } from "./stubs.ts";

const ENTRY = "@neon-pixels/nuxt-auth/testing";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function load() {
  stubNitro();
  return import(ENTRY);
}

function eventWith(auth: unknown): never {
  return { context: { auth } } as never;
}

describe("the ./testing entry", () => {
  it("builds a valid session context with overridable fields", async () => {
    const { buildSessionAuthContext, requireAuth } = await load();
    const defaults = buildSessionAuthContext();
    expect(defaults).toEqual({
      userId: "user-1",
      providerId: "user_1",
      method: "session",
      factorVerificationAges: null,
    });
    const custom = buildSessionAuthContext({ userId: "user-2" });
    expect(custom.userId).toBe("user-2");
    expect(requireAuth(eventWith(custom))).toBe(custom);
  });

  it("exports requireAuth, which answers 401 without a context", async () => {
    const { requireAuth } = await load();
    expect(() => requireAuth(eventWith(undefined))).toThrow(
      expect.objectContaining({ statusCode: 401 }),
    );
  });

  it("exports assertRecentReverification", async () => {
    const { assertRecentReverification, buildSessionAuthContext } =
      await load();
    expect(() =>
      assertRecentReverification(eventWith(buildSessionAuthContext())),
    ).toThrow(expect.objectContaining({ statusCode: 403 }));
    expect(() =>
      assertRecentReverification(
        eventWith(buildSessionAuthContext({ factorVerificationAges: [1, 1] })),
      ),
    ).not.toThrow();
  });

  it("exports verifySessionToken, which answers 500 without a secret key", async () => {
    stubNitro({ secretKey: "" });
    const { verifySessionToken } = await import(ENTRY);
    await expect(verifySessionToken("token")).rejects.toMatchObject({
      statusCode: 500,
    });
  });
});

describe("the ./build additions", () => {
  it("exports isClerkWebhookRequest", () => {
    expect(isClerkWebhookRequest("/api/webhooks/clerk", "POST")).toBe(true);
    expect(isClerkWebhookRequest("/api/webhooks/clerk", "GET")).toBe(false);
  });

  it("exports the error and webhook payload types", () => {
    const details: AuthErrorDetails = {
      statusCode: 401,
      statusMessage: "Unauthorized",
      code: undefined,
    };
    const payload: ClerkWebhookPayload | null = null;
    expect(details.statusCode).toBe(401);
    expect(payload).toBeNull();
  });
});
