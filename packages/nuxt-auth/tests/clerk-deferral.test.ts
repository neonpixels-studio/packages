import { describe, expect, it } from "vitest";
import {
  hasClerkSessionCookie,
  isDeferredPath,
  queryOf,
  reloadTargetFor,
  shouldDeferClerk,
} from "../shared/lib/clerk-deferral.ts";

const DEFERRED = ["/", "/pricing", "/docs"];

describe("shouldDeferClerk", () => {
  it("defers a listed path for a visitor with no cookies", () => {
    expect(shouldDeferClerk("/pricing", "", DEFERRED)).toBe(true);
  });

  it("defers a listed path when the cookies are not Clerk's", () => {
    expect(shouldDeferClerk("/pricing", "theme=dark; other=1", DEFERRED)).toBe(
      true,
    );
  });

  it("never defers a path that is not listed", () => {
    expect(shouldDeferClerk("/account", "", DEFERRED)).toBe(false);
    expect(shouldDeferClerk("/pricing/extra", "", DEFERRED)).toBe(false);
  });

  it("never defers anything with an empty list, so Clerk loads on every page", () => {
    expect(shouldDeferClerk("/", "", [])).toBe(false);
    expect(shouldDeferClerk("/pricing", "", [])).toBe(false);
  });

  it("matches exact paths only, not prefixes", () => {
    expect(shouldDeferClerk("/docs/intro", "", DEFERRED)).toBe(false);
    expect(shouldDeferClerk("/doc", "", DEFERRED)).toBe(false);
  });

  it("ignores a trailing slash on the path and on the list", () => {
    expect(shouldDeferClerk("/pricing/", "", DEFERRED)).toBe(true);
    expect(shouldDeferClerk("/pricing", "", ["/pricing/"])).toBe(true);
    expect(shouldDeferClerk("/", "", DEFERRED)).toBe(true);
  });

  it("does not defer a request carrying a Clerk handshake or dev-browser parameter", () => {
    expect(
      shouldDeferClerk("/pricing", "", DEFERRED, "?__clerk_handshake=abc"),
    ).toBe(false);
    expect(
      shouldDeferClerk("/pricing", "", DEFERRED, "a=1&__clerk_db_jwt=abc"),
    ).toBe(false);
    expect(shouldDeferClerk("/pricing", "", DEFERRED, "__clerk_x")).toBe(false);
  });

  it("does not count a value that merely contains __clerk", () => {
    expect(shouldDeferClerk("/pricing", "", DEFERRED, "?next=__clerk_x")).toBe(
      true,
    );
    expect(shouldDeferClerk("/pricing", "", DEFERRED, "?a__clerk=1")).toBe(
      true,
    );
  });

  it("reads names the way Clerk does: percent-decoded, after one leading ?", () => {
    expect(
      shouldDeferClerk("/pricing", "", DEFERRED, "?%5F%5Fclerk_handshake=a"),
    ).toBe(false);
    expect(shouldDeferClerk("/pricing", "", DEFERRED, "??__clerk_x=1")).toBe(
      true,
    );
  });

  it("still defers with an unrelated query and no cookies", () => {
    expect(shouldDeferClerk("/pricing", "", DEFERRED, "?utm=x")).toBe(true);
    expect(shouldDeferClerk("/pricing", "", DEFERRED, "")).toBe(true);
  });

  it("does not defer when the request carries a session cookie", () => {
    expect(shouldDeferClerk("/pricing", "__session=abc", DEFERRED)).toBe(false);
  });

  it("does not defer when the client cookie says a session exists", () => {
    expect(
      shouldDeferClerk("/pricing", "__client_uat=1700000000", DEFERRED),
    ).toBe(false);
  });

  it("defers when the client cookie says signed out", () => {
    expect(shouldDeferClerk("/pricing", "__client_uat=0", DEFERRED)).toBe(true);
  });
});

describe("hasClerkSessionCookie", () => {
  it.each([
    ["a session cookie", "__session=abc"],
    ["a session cookie among others", "a=1; __session=abc; b=2"],
    ["a client cookie with a timestamp", "__client_uat=1700000000"],
    ["a client cookie for one instance", "__client_uat_x1y2=1700000000"],
    ["a session cookie for one instance", "__session_x1y2=abc"],
  ])("is true for %s", (_name, header) => {
    expect(hasClerkSessionCookie(header)).toBe(true);
  });

  it.each([
    ["no header", ""],
    ["unrelated cookies", "a=1; b=2"],
    ["a signed-out client cookie", "__client_uat=0"],
    ["a signed-out client cookie for one instance", "__client_uat_x1y2=0"],
    ["an empty session cookie", "__session="],
    ["an empty client cookie", "__client_uat="],
    ["a cookie that only starts with the name", "__sessions=abc"],
    ["a value that merely contains the name", "a=__session=abc"],
    ["a malformed part", "__session"],
  ])("is false for %s", (_name, header) => {
    expect(hasClerkSessionCookie(header)).toBe(false);
  });

  it("is true when any one of several instance cookies is signed in", () => {
    expect(
      hasClerkSessionCookie("__client_uat_a=0; __client_uat_b=1700000000"),
    ).toBe(true);
  });
});

describe("isDeferredPath", () => {
  it("compares whole paths", () => {
    expect(isDeferredPath("/docs", DEFERRED)).toBe(true);
    expect(isDeferredPath("/docs2", DEFERRED)).toBe(false);
  });
});

describe("queryOf", () => {
  it("keeps the leading ? and drops the fragment", () => {
    expect(queryOf("/pricing?a=1#top")).toBe("?a=1");
    expect(queryOf("/pricing??a=1")).toBe("??a=1");
  });

  it("is empty with no query, or when the ? is only in the fragment", () => {
    expect(queryOf("/pricing")).toBe("");
    expect(queryOf("/pricing#?a=1")).toBe("");
  });
});

describe("reloadTargetFor", () => {
  const ORIGIN = "https://app.example.com";

  it("loads the full document for a deferred page whose URL carries a Clerk parameter", () => {
    expect(
      reloadTargetFor(
        { path: "/docs", fullPath: "/docs?__clerk_db_jwt=abc" },
        ORIGIN,
        DEFERRED,
      ),
    ).toBe("https://app.example.com/docs?__clerk_db_jwt=abc");
  });

  it("stays in the app for another deferred page", () => {
    expect(
      reloadTargetFor(
        { path: "/docs", fullPath: "/docs?x=1" },
        ORIGIN,
        DEFERRED,
      ),
    ).toBeNull();
  });

  it("loads the full document for a page that is not deferred, keeping the query and hash", () => {
    expect(
      reloadTargetFor(
        { path: "/trips", fullPath: "/trips?tab=2#top" },
        ORIGIN,
        DEFERRED,
      ),
    ).toBe("https://app.example.com/trips?tab=2#top");
  });

  it("keeps a path that begins with two slashes on the site", () => {
    expect(
      reloadTargetFor(
        { path: "//evil.example", fullPath: "//evil.example" },
        ORIGIN,
        DEFERRED,
      ),
    ).toBe("https://app.example.com//evil.example");
  });

  it("reloads for every page when nothing is deferred", () => {
    expect(reloadTargetFor({ path: "/", fullPath: "/" }, ORIGIN, [])).toBe(
      "https://app.example.com/",
    );
  });
});
