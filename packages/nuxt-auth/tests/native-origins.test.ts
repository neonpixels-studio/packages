import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isNativeOrigin } from "../shared/lib/native-origins.ts";
import {
  generateTestKeys,
  signSessionToken,
  type TestTokenClaims,
} from "./session-token.ts";
import { stubNitro, type StubConfig } from "./stubs.ts";

const SITE_ORIGIN = "https://app.example.com";
const NATIVE_ORIGIN = "capacitor://localhost";
const STALE_MINUTES = 60;

const keys = generateTestKeys();

type TestEvent = {
  path: string;
  method: string;
  headers: Record<string, string>;
  context: { auth?: unknown };
};

function stubLayer(config: StubConfig = {}): void {
  stubNitro({
    jwtKey: keys.publicKeyPem,
    authorizedParties: [SITE_ORIGIN],
    nativeOrigins: [NATIVE_ORIGIN],
    ...config,
  });
}

function sign(claims: TestTokenClaims = {}): string {
  return signSessionToken(keys.privateKeyPem, {
    sub: "user_1",
    sid: "sess_1",
    ...claims,
  });
}

async function loadVerify() {
  return (await import("../server/utils/verifySessionToken.ts"))
    .verifySessionToken;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("network access is not allowed");
    }),
  );
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isNativeOrigin", () => {
  it("matches a listed origin exactly", () => {
    expect(isNativeOrigin(NATIVE_ORIGIN, [NATIVE_ORIGIN])).toBe(true);
  });

  it.each([
    undefined,
    "",
    "capacitor://localhost/",
    "capacitor://localhost.evil.example",
    "capacitor://local",
    "CAPACITOR://localhost",
    `${NATIVE_ORIGIN}, ${SITE_ORIGIN}`,
  ])("does not match %j", (requestOrigin) => {
    expect(isNativeOrigin(requestOrigin, [NATIVE_ORIGIN])).toBe(false);
  });

  it("never matches a null or wildcard entry loosely", () => {
    expect(isNativeOrigin("null", ["null"])).toBe(false);
    expect(isNativeOrigin(NATIVE_ORIGIN, ["*", "capacitor://*"])).toBe(false);
  });

  it.each([undefined, null, NATIVE_ORIGIN, { 0: NATIVE_ORIGIN }])(
    "matches nothing when the option is %j",
    (nativeOrigins) => {
      expect(isNativeOrigin(NATIVE_ORIGIN, nativeOrigins)).toBe(false);
    },
  );
});

describe("verifySessionToken for a native app", () => {
  it("accepts a token without azp from a listed origin, with its factor ages", async () => {
    stubLayer();
    const verifySessionToken = await loadVerify();
    expect(
      await verifySessionToken(sign({ fva: [1, -1] }), NATIVE_ORIGIN),
    ).toEqual({ providerId: "user_1", factorVerificationAges: [1, -1] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([undefined, [], NATIVE_ORIGIN])(
    "rejects a token without azp when the option is %j",
    async (nativeOrigins) => {
      stubLayer({ nativeOrigins });
      const verifySessionToken = await loadVerify();
      expect(await verifySessionToken(sign(), NATIVE_ORIGIN)).toBeNull();
    },
  );

  it.each([undefined, "", "null", "tauri://localhost", SITE_ORIGIN])(
    "rejects a token without azp from the origin %j",
    async (requestOrigin) => {
      stubLayer();
      const verifySessionToken = await loadVerify();
      expect(await verifySessionToken(sign(), requestOrigin)).toBeNull();
    },
  );

  it.each(["https://evil.example", "", NATIVE_ORIGIN])(
    "still rejects a token whose azp is %j from a listed origin",
    async (azp) => {
      stubLayer();
      const verifySessionToken = await loadVerify();
      expect(await verifySessionToken(sign({ azp }), NATIVE_ORIGIN)).toBeNull();
    },
  );

  it.each([undefined, NATIVE_ORIGIN, "https://evil.example"])(
    "leaves a token with an authorized azp unaffected from the origin %j",
    async (requestOrigin) => {
      stubLayer();
      const verifySessionToken = await loadVerify();
      const token = sign({ azp: SITE_ORIGIN });
      expect((await verifySessionToken(token, requestOrigin))?.providerId).toBe(
        "user_1",
      );
    },
  );

  it.each([
    ["expired", { expiresIn: -600 }],
    ["not active yet", { notBeforeIn: 600 }],
    ["pending", { sts: "pending" }],
    ["without a subject", { sub: undefined }],
  ])("rejects a token without azp that is %s", async (_label, claims) => {
    stubLayer();
    const verifySessionToken = await loadVerify();
    expect(await verifySessionToken(sign(claims), NATIVE_ORIGIN)).toBeNull();
  });

  it.each([undefined, ""])(
    "rejects a token without azp whose sid is %j",
    async (sid) => {
      stubLayer();
      const verifySessionToken = await loadVerify();
      expect(await verifySessionToken(sign({ sid }), NATIVE_ORIGIN)).toBeNull();
    },
  );

  it("names the native origins option when an azp-less token is rejected", async () => {
    stubLayer();
    const verifySessionToken = await loadVerify();
    await verifySessionToken(sign(), "tauri://localhost");
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain(
      "auth.nativeOrigins",
    );
  });

  it("rejects a token without azp signed by another key", async () => {
    stubLayer();
    const verifySessionToken = await loadVerify();
    const token = signSessionToken(generateTestKeys().privateKeyPem, {
      sub: "user_1",
      sid: "sess_1",
    });
    expect(await verifySessionToken(token, NATIVE_ORIGIN)).toBeNull();
  });

  it("rejects a malformed token from a listed origin", async () => {
    stubLayer();
    const verifySessionToken = await loadVerify();
    expect(await verifySessionToken("a.b.c", NATIVE_ORIGIN)).toBeNull();
  });
});

describe("a native session on an API request", () => {
  beforeEach(() => {
    vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
  });

  // Authenticates the way a real request does, then returns the guard with it.
  async function authenticate(claims: TestTokenClaims) {
    stubLayer();
    const registry = await import("../server/lib/auth-users.ts");
    registry.authStoreRegistry.define({
      findByProviderId: async () => ({ id: "local_1", deleted: false }),
      create: async () => ({ id: "local_1" }),
    });
    const middleware = (await import("../server/middleware/auth-api.ts"))
      .default as unknown as (event: TestEvent) => Promise<void>;
    const { assertRecentReverification } =
      await import("../server/utils/assertRecentReverification.ts");
    const event: TestEvent = {
      path: "/api/account",
      method: "DELETE",
      headers: {
        authorization: `Bearer ${sign(claims)}`,
        origin: NATIVE_ORIGIN,
      },
      context: {},
    };
    await middleware(event);
    return {
      auth: event.context.auth,
      reverify: () => assertRecentReverification(event as never),
    };
  }

  it("is a session that passes reverification when recently verified", async () => {
    const { auth, reverify } = await authenticate({ fva: [1, -1] });
    expect(auth).toEqual({
      userId: "local_1",
      providerId: "user_1",
      method: "session",
      factorVerificationAges: [1, -1],
    });
    expect(reverify).not.toThrow();
  });

  it.each([
    ["a stale", [STALE_MINUTES, -1]],
    ["no", undefined],
  ])("fails reverification with %s fva claim", async (_label, fva) => {
    const { reverify } = await authenticate({ fva });
    expect(reverify).toThrowError(expect.objectContaining({ statusCode: 403 }));
  });
});
