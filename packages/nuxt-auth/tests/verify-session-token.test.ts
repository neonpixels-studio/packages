import {
  TokenVerificationError,
  TokenVerificationErrorReason,
} from "@clerk/backend/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateTestKeys, signSessionToken } from "./session-token.ts";
import { stubNitro } from "./stubs.ts";

const verifyTokenMock = vi.fn();

vi.mock("@clerk/backend", async (importOriginal) => {
  const original = await importOriginal<typeof import("@clerk/backend")>();
  return {
    ...original,
    verifyToken: (...args: Parameters<typeof original.verifyToken>) =>
      verifyTokenMock.getMockImplementation()
        ? verifyTokenMock(...args)
        : original.verifyToken(...args),
  };
});

async function load() {
  return (await import("../server/utils/verifySessionToken.ts"))
    .verifySessionToken;
}

beforeEach(() => {
  verifyTokenMock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("verifySessionToken with a mocked verifier", () => {
  it("returns the provider id and the parsed ages for a valid token", async () => {
    stubNitro();
    verifyTokenMock.mockResolvedValue({ sub: "user_1", fva: [2, -1] });
    const verifySessionToken = await load();
    expect(await verifySessionToken("t")).toEqual({
      providerId: "user_1",
      factorVerificationAges: [2, -1],
    });
  });

  it("returns null ages when the claim is missing", async () => {
    stubNitro();
    verifyTokenMock.mockResolvedValue({ sub: "user_1" });
    const verifySessionToken = await load();
    expect((await verifySessionToken("t"))?.factorVerificationAges).toBeNull();
  });

  it("passes the secret key, and only the options that are set", async () => {
    stubNitro({ secretKey: "sk_a" });
    verifyTokenMock.mockResolvedValue({ sub: "user_1" });
    const verifySessionToken = await load();
    await verifySessionToken("t");
    expect(verifyTokenMock).toHaveBeenCalledWith("t", { secretKey: "sk_a" });
  });

  it("passes the authorized parties and the JWT key when configured", async () => {
    stubNitro({ authorizedParties: ["https://a.example"], jwtKey: "pem" });
    verifyTokenMock.mockResolvedValue({ sub: "user_1" });
    const verifySessionToken = await load();
    await verifySessionToken("t");
    expect(verifyTokenMock).toHaveBeenCalledWith("t", {
      secretKey: "sk_test_value",
      authorizedParties: ["https://a.example"],
      jwtKey: "pem",
    });
  });

  it("returns null for a token without a subject", async () => {
    stubNitro();
    verifyTokenMock.mockResolvedValue({});
    const verifySessionToken = await load();
    expect(await verifySessionToken("t")).toBeNull();
  });

  it.each([
    TokenVerificationErrorReason.TokenExpired,
    TokenVerificationErrorReason.TokenNotActiveYet,
    TokenVerificationErrorReason.TokenInvalidSignature,
    TokenVerificationErrorReason.TokenInvalid,
    TokenVerificationErrorReason.TokenInvalidAuthorizedParties,
    TokenVerificationErrorReason.JWKKidMismatch,
  ])("returns null for the reason %s", async (reason) => {
    stubNitro();
    verifyTokenMock.mockRejectedValue(
      new TokenVerificationError({ message: "x", reason }),
    );
    const verifySessionToken = await load();
    expect(await verifySessionToken("t")).toBeNull();
  });

  it("answers 503 when the keys could not be fetched", async () => {
    stubNitro();
    verifyTokenMock.mockRejectedValue(
      new TokenVerificationError({
        message: "jwks down",
        reason: TokenVerificationErrorReason.RemoteJWKFailedToLoad,
      }),
    );
    const verifySessionToken = await load();
    await expect(verifySessionToken("t")).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it("answers 503 for an error that is not a Clerk error", async () => {
    stubNitro();
    verifyTokenMock.mockRejectedValue(new Error("socket hang up"));
    const verifySessionToken = await load();
    await expect(verifySessionToken("t")).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it("answers 500 naming the variable, never a value, when the secret key is empty", async () => {
    stubNitro({ secretKey: "", jwtKey: "SECRET-JWT-VALUE" });
    verifyTokenMock.mockResolvedValue({ sub: "user_1" });
    const verifySessionToken = await load();
    const error = await verifySessionToken("t").catch(
      (caught: unknown) => caught,
    );
    expect(error).toMatchObject({ statusCode: 500 });
    expect((error as Error).message).toContain("NUXT_CLERK_SECRET_KEY");
    expect((error as Error).message).not.toContain("SECRET-JWT-VALUE");
    expect(verifyTokenMock).not.toHaveBeenCalled();
  });
});

describe("verifySessionToken with the real verifier and a JWT key", () => {
  const origin = "https://app.example.com";
  const keys = generateTestKeys();

  beforeEach(() => {
    // With a JWT key the verifier must not fetch keys from Clerk.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network access is not allowed");
      }),
    );
  });

  it("accepts a token signed by the key without a network request", async () => {
    stubNitro({ jwtKey: keys.publicKeyPem, authorizedParties: [origin] });
    const token = signSessionToken(keys.privateKeyPem, {
      sub: "user_1",
      azp: origin,
      fva: [1, -1],
    });
    const verifySessionToken = await load();
    expect(await verifySessionToken(token)).toEqual({
      providerId: "user_1",
      factorVerificationAges: [1, -1],
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a token issued for another origin", async () => {
    stubNitro({ jwtKey: keys.publicKeyPem, authorizedParties: [origin] });
    const token = signSessionToken(keys.privateKeyPem, {
      sub: "user_1",
      azp: "https://evil.example",
    });
    const verifySessionToken = await load();
    expect(await verifySessionToken(token)).toBeNull();
  });

  it("accepts any origin when no authorized parties are configured", async () => {
    stubNitro({ jwtKey: keys.publicKeyPem });
    const token = signSessionToken(keys.privateKeyPem, {
      sub: "user_1",
      azp: "https://other.example",
    });
    const verifySessionToken = await load();
    expect((await verifySessionToken(token))?.providerId).toBe("user_1");
  });

  it("rejects an expired token", async () => {
    stubNitro({ jwtKey: keys.publicKeyPem });
    const token = signSessionToken(keys.privateKeyPem, {
      sub: "user_1",
      expiresIn: -600,
    });
    const verifySessionToken = await load();
    expect(await verifySessionToken(token)).toBeNull();
  });

  it("rejects a token that is not active yet", async () => {
    stubNitro({ jwtKey: keys.publicKeyPem });
    const token = signSessionToken(keys.privateKeyPem, {
      sub: "user_1",
      notBeforeIn: 600,
    });
    const verifySessionToken = await load();
    expect(await verifySessionToken(token)).toBeNull();
  });

  it("rejects a token signed by another key", async () => {
    stubNitro({ jwtKey: keys.publicKeyPem });
    const token = signSessionToken(generateTestKeys().privateKeyPem, {
      sub: "user_1",
    });
    const verifySessionToken = await load();
    expect(await verifySessionToken(token)).toBeNull();
  });

  it("rejects a token whose session is pending", async () => {
    stubNitro({ jwtKey: keys.publicKeyPem });
    const token = signSessionToken(keys.privateKeyPem, {
      sub: "user_1",
      sts: "pending",
    });
    const verifySessionToken = await load();
    expect(await verifySessionToken(token)).toBeNull();
  });

  it("rejects a malformed token", async () => {
    stubNitro({ jwtKey: keys.publicKeyPem });
    const verifySessionToken = await load();
    expect(await verifySessionToken("a.b.c")).toBeNull();
  });
});

describe("verifySessionToken rejection logging", () => {
  function reject(reason: TokenVerificationErrorReason) {
    verifyTokenMock.mockRejectedValue(
      new TokenVerificationError({ message: "x", reason }),
    );
  }

  it("warns once for a reason and names the secret key variable", async () => {
    stubNitro();
    reject(TokenVerificationErrorReason.TokenInvalidSignature);
    const verifySessionToken = await load();
    expect(await verifySessionToken("t")).toBeNull();
    expect(await verifySessionToken("t")).toBeNull();
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain(
      "NUXT_CLERK_SECRET_KEY",
    );
  });

  it("warns separately for a different reason and names the site URL", async () => {
    stubNitro();
    const verifySessionToken = await load();
    reject(TokenVerificationErrorReason.TokenInvalidSignature);
    await verifySessionToken("t");
    reject(TokenVerificationErrorReason.TokenInvalidAuthorizedParties);
    await verifySessionToken("t");
    await verifySessionToken("t");
    expect(console.warn).toHaveBeenCalledTimes(2);
    expect(vi.mocked(console.warn).mock.calls[1]?.[0]).toContain(
      "NUXT_PUBLIC_SITE_URL",
    );
  });

  it("never logs the token or a key", async () => {
    const secretKey = ["sk", "marker", "value"].join("_");
    const token = ["token", "marker", "value"].join("-");
    stubNitro({ secretKey, jwtKey: "JWT-KEY-MARKER" });
    reject(TokenVerificationErrorReason.TokenInvalid);
    const verifySessionToken = await load();
    await verifySessionToken(token);
    expect(console.warn).toHaveBeenCalledTimes(1);
    const output = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(output).not.toContain(token);
    expect(output).not.toContain(secretKey);
    expect(output).not.toContain("JWT-KEY-MARKER");
  });

  it("names the JWT key variable for a key reason when a JWT key is set", async () => {
    stubNitro({ jwtKey: "pem" });
    reject(TokenVerificationErrorReason.TokenInvalidSignature);
    const verifySessionToken = await load();
    await verifySessionToken("t");
    const message = String(vi.mocked(console.warn).mock.calls[0]?.[0]);
    expect(message).toContain("NUXT_CLERK_JWT_KEY");
    expect(message).not.toContain("NUXT_CLERK_SECRET_KEY");
  });

  it("names the secret key for a key id mismatch without a JWT key", async () => {
    stubNitro();
    reject(TokenVerificationErrorReason.JWKKidMismatch);
    const verifySessionToken = await load();
    await verifySessionToken("t");
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain(
      "NUXT_CLERK_SECRET_KEY",
    );
  });

  it("keeps the site URL hint for authorized parties when a JWT key is set", async () => {
    stubNitro({ jwtKey: "pem" });
    reject(TokenVerificationErrorReason.TokenInvalidAuthorizedParties);
    const verifySessionToken = await load();
    await verifySessionToken("t");
    const message = String(vi.mocked(console.warn).mock.calls[0]?.[0]);
    expect(message).toContain("NUXT_PUBLIC_SITE_URL");
    expect(message).not.toContain("NUXT_CLERK_JWT_KEY");
  });

  it("gives the clock hint for an expired token", async () => {
    stubNitro();
    reject(TokenVerificationErrorReason.TokenExpired);
    const verifySessionToken = await load();
    await verifySessionToken("t");
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain("clock skew");
  });

  it.each([
    TokenVerificationErrorReason.TokenInvalid,
    TokenVerificationErrorReason.TokenInvalidAlgorithm,
  ])("gives the generic hint for the unmapped reason %s", async (reason) => {
    stubNitro();
    reject(reason);
    const verifySessionToken = await load();
    await verifySessionToken("t");
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toContain(
      "the token is malformed or failed verification",
    );
  });

  it("does not warn on an outage and keeps the 503", async () => {
    stubNitro();
    reject(TokenVerificationErrorReason.RemoteJWKFailedToLoad);
    const verifySessionToken = await load();
    await expect(verifySessionToken("t")).rejects.toMatchObject({
      statusCode: 503,
    });
    expect(console.warn).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});
