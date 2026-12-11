import { afterEach, describe, expect, it, vi } from "vitest";
import { isClerkWebhookRequest } from "@neon-pixels/nuxt-auth/build";
import { stubNitro } from "./stubs.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function load(options?: Parameters<typeof stubNitro>[0]) {
  stubNitro(options);
  return import("@neon-pixels/nuxt-auth/testing");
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
    expect(custom).toEqual({ ...defaults, userId: "user-2" });
    expect(requireAuth(eventWith(custom))).toBe(custom);
  });

  it("keeps the default when an override is undefined", async () => {
    const { buildSessionAuthContext } = await load();
    expect(
      buildSessionAuthContext({
        userId: undefined,
        factorVerificationAges: undefined,
      }),
    ).toEqual(buildSessionAuthContext());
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

  it("exports exactly the documented helpers", async () => {
    const entry = await load();
    expect(Object.keys(entry).sort()).toEqual([
      "assertRecentReverification",
      "buildSessionAuthContext",
      "requireAuth",
    ]);
  });

  it("does not load @clerk/backend when imported", async () => {
    vi.resetModules();
    vi.doMock("@clerk/backend", () => {
      throw new Error("loaded");
    });
    try {
      await expect(load()).resolves.toBeDefined();
    } finally {
      vi.doUnmock("@clerk/backend");
      vi.resetModules();
    }
  });
});

describe("the ./build additions", () => {
  it("exports isClerkWebhookRequest", () => {
    expect(isClerkWebhookRequest("/api/webhooks/clerk", "POST")).toBe(true);
    expect(isClerkWebhookRequest("/api/webhooks/clerk", "GET")).toBe(false);
  });
});
