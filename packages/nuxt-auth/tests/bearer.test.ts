import { describe, expect, it } from "vitest";
import {
  isApiPath,
  looksLikeJwt,
  parseBearerToken,
  normalizeRequestPath,
  pathnameOf,
} from "../shared/lib/bearer.ts";

describe("parseBearerToken", () => {
  it.each([
    ["Bearer abc", "abc"],
    ["bearer abc", "abc"],
    ["BEARER abc", "abc"],
    ["Bearer    abc", "abc"],
    ["Bearer abc   ", "abc"],
    ["Bearer a.b.c", "a.b.c"],
  ])("accepts %j", (header, token) => {
    expect(parseBearerToken(header)).toBe(token);
  });

  it.each([
    undefined,
    null,
    "",
    "Bearer",
    "Bearer ",
    "Bearer    ",
    "Basic abc",
    "Bearerabc",
    "Bearer abc def",
    "Bearer\tabc",
    "Token Bearer abc",
  ])("rejects %j", (header) => {
    expect(parseBearerToken(header)).toBeNull();
  });
});

describe("looksLikeJwt", () => {
  it("needs three non-empty dot-separated parts", () => {
    expect(looksLikeJwt("a.b.c")).toBe(true);
    expect(looksLikeJwt("a.b")).toBe(false);
    expect(looksLikeJwt("a.b.c.d")).toBe(false);
    expect(looksLikeJwt("a..c")).toBe(false);
    expect(looksLikeJwt("key_live_abc")).toBe(false);
  });
});

describe("isApiPath and pathnameOf", () => {
  it("treats /api and the paths under it as the API", () => {
    expect(isApiPath("/api/records")).toBe(true);
    expect(isApiPath("/api/records?x=1")).toBe(true);
    expect(isApiPath("/api")).toBe(true);
    expect(isApiPath("/api?x=1")).toBe(true);
    expect(isApiPath("/")).toBe(false);
    expect(isApiPath("/apiary")).toBe(false);
    expect(isApiPath("/pages/api/x")).toBe(false);
    expect(isApiPath("/?next=/api/x")).toBe(false);
  });

  it("drops the query string and fragment", () => {
    expect(pathnameOf("/api/x?a=1#top")).toBe("/api/x");
  });
});

describe("normalizeRequestPath", () => {
  const apiSpellings = [
    "/api",
    "/api/x",
    "/API/x",
    "/%61pi/x",
    "/%61pi",
    "//api/x",
    "/api//x",
    "/api/%zz",
    "/%",
  ];

  it.each(apiSpellings)("classifies %s as the API", (spelling) => {
    expect(normalizeRequestPath(spelling).isApi).toBe(true);
    expect(normalizeRequestPath(`${spelling}?a=1#top`).isApi).toBe(true);
    expect(isApiPath(spelling)).toBe(true);
  });

  it.each(["/apix", "/", "/pages/api/x", "/%2561pi/x", "/?next=/api/x"])(
    "classifies %s as a page",
    (spelling) => {
      expect(normalizeRequestPath(spelling).isApi).toBe(false);
      expect(normalizeRequestPath(`${spelling}?a=1`).isApi).toBe(false);
    },
  );

  it("hands back a decoded pathname with repeated slashes collapsed", () => {
    expect(normalizeRequestPath("/%61pi//x?a=1").pathname).toBe("/api/x");
    expect(normalizeRequestPath("//api///x").pathname).toBe("/api/x");
    expect(normalizeRequestPath("/api/Public").pathname).toBe("/api/Public");
  });

  it("decodes only once", () => {
    expect(normalizeRequestPath("/api/%2561").pathname).toBe("/api/%61");
  });

  it("keeps a question mark that was encoded in the path", () => {
    expect(normalizeRequestPath("/api/a%3Fb?c=1").pathname).toBe("/api/a?b");
  });

  it.each([
    "/api/public%2Fx",
    "/api/a%5Cb",
    "/api/public/%2e%2e/me",
    "/api/./x",
  ])("marks %s ambiguous but still an API path", (spelling) => {
    const result = normalizeRequestPath(spelling);
    expect(result.isApi).toBe(true);
    expect(result.isAmbiguous).toBe(true);
  });

  it.each([
    "/./api/me",
    "/%2e/api/me",
    "/x/../api/me",
    "/%5Capi/me",
    "/api%5Cme",
    "/api/public\\..\\me",
  ])(
    "fails closed on %s, which is ambiguous and has an api segment",
    (spelling) => {
      const result = normalizeRequestPath(spelling);
      expect(result.isApi).toBe(true);
      expect(result.isAmbiguous).toBe(true);
    },
  );

  it("does not turn an ambiguous page path into an API path", () => {
    const result = normalizeRequestPath("/docs/a%2Fb");
    expect(result.isApi).toBe(false);
    expect(result.isAmbiguous).toBe(true);
  });

  it("treats a malformed escape as an API path and keeps the raw pathname", () => {
    expect(normalizeRequestPath("/api//x/%zz?a=1")).toEqual({
      pathname: "/api/x/%zz",
      isApi: true,
      isAmbiguous: true,
    });
    expect(normalizeRequestPath("/api/x").isAmbiguous).toBe(false);
  });
});
