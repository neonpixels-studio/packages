import { describe, expect, it } from "vitest";
import {
  clerkOriginFromPublishableKey,
  sentryOriginFromDsn,
  sentryReportEndpointFromDsn,
} from "../src/index.ts";

const encodeKey = (host: string, prefix = "pk_test_") =>
  `${prefix}${Buffer.from(`${host}$`).toString("base64")}`;

describe("clerkOriginFromPublishableKey", () => {
  it("derives the frontend API origin", () => {
    expect(clerkOriginFromPublishableKey(encodeKey("clerk.example.com"))).toBe(
      "https://clerk.example.com",
    );
    expect(
      clerkOriginFromPublishableKey(encodeKey("clerk.example.com", "pk_live_")),
    ).toBe("https://clerk.example.com");
  });

  it("accepts a key without padding", () => {
    const unpadded = Buffer.from("a.example.com$")
      .toString("base64")
      .replace(/=+$/, "");
    expect(clerkOriginFromPublishableKey(`pk_live_${unpadded}`)).toBe(
      "https://a.example.com",
    );
  });

  it("returns undefined, not an error, for a payload of impossible length", () => {
    expect(clerkOriginFromPublishableKey("pk_test_abcde")).toBeUndefined();
  });

  it.each([
    undefined,
    null,
    "",
    "not-a-key",
    "pk_test_",
    "pk_test_!!!",
    `pk_test_${Buffer.from("clerk.example.com").toString("base64")}`,
    encodeKey("evil.example.com/path"),
    encodeKey("nodots"),
  ])("returns undefined for %s", (value) => {
    expect(clerkOriginFromPublishableKey(value)).toBeUndefined();
  });
});

describe("sentryOriginFromDsn", () => {
  it("derives the ingest origin and ignores key and project", () => {
    expect(sentryOriginFromDsn("https://abc@o1.ingest.us.sentry.io/42")).toBe(
      "https://o1.ingest.us.sentry.io",
    );
  });

  it.each([undefined, null, "", "garbage", "http://abc@o1.ingest.sentry.io/1"])(
    "returns undefined for %s",
    (value) => {
      expect(sentryOriginFromDsn(value)).toBeUndefined();
    },
  );
});

describe("sentryReportEndpointFromDsn", () => {
  const PUBLIC_KEY = "examplepublickey";
  const dsn = `https://${PUBLIC_KEY}@o1.ingest.example.sentry.io/456`;

  it("builds the endpoint from a plain DSN", () => {
    expect(sentryReportEndpointFromDsn(dsn)).toBe(
      "https://o1.ingest.example.sentry.io/api/456/security/?sentry_key=examplepublickey",
    );
  });

  it("keeps a path prefix before the project id", () => {
    expect(
      sentryReportEndpointFromDsn(
        `https://${PUBLIC_KEY}@sentry.example.test/errors/sub/789`,
      ),
    ).toBe(
      "https://sentry.example.test/errors/sub/api/789/security/?sentry_key=examplepublickey",
    );
  });

  it("keeps an explicit port", () => {
    expect(
      sentryReportEndpointFromDsn(
        `https://${PUBLIC_KEY}@sentry.example.test:9000/789`,
      ),
    ).toBe(
      "https://sentry.example.test:9000/api/789/security/?sentry_key=examplepublickey",
    );
  });

  it("does not encode a percent-encoded key twice", () => {
    const endpoint = sentryReportEndpointFromDsn(
      "https://key%2Bone@sentry.example.test/5",
    );
    expect(new URL(endpoint!).searchParams.get("sentry_key")).toBe("key+one");
  });

  it("throws a TypeError for a malformed percent-escape in the key", () => {
    expect(() =>
      sentryReportEndpointFromDsn("https://bad%zz@sentry.example.test/5"),
    ).toThrow(TypeError);
  });

  it("adds the environment when given", () => {
    expect(sentryReportEndpointFromDsn(dsn, { environment: "preview" })).toBe(
      "https://o1.ingest.example.sentry.io/api/456/security/?sentry_key=examplepublickey&sentry_environment=preview",
    );
  });

  it("omits the environment when it is empty", () => {
    expect(sentryReportEndpointFromDsn(dsn, { environment: "" })).toBe(
      sentryReportEndpointFromDsn(dsn),
    );
  });

  it("encodes an environment name", () => {
    const endpoint = sentryReportEndpointFromDsn(dsn, {
      environment: "pr 12&x=1#a",
    });
    expect(endpoint).toContain("sentry_environment=pr+12%26x%3D1%23a");
    expect(new URL(endpoint!).searchParams.get("sentry_environment")).toBe(
      "pr 12&x=1#a",
    );
  });

  it("never copies a legacy secret key", () => {
    const endpoint = sentryReportEndpointFromDsn(
      "https://publickey:legacysecret@sentry.example.test/5",
    );
    expect(endpoint).toContain("sentry_key=publickey");
    expect(endpoint).not.toContain("legacysecret");
  });

  it("accepts a trailing slash", () => {
    expect(sentryReportEndpointFromDsn(`${dsn}/`)).toBe(
      sentryReportEndpointFromDsn(dsn),
    );
  });

  it.each([undefined, null, ""])("returns undefined for %j", (value) => {
    expect(sentryReportEndpointFromDsn(value)).toBeUndefined();
  });

  it.each([
    ["http", `http://${PUBLIC_KEY}@o1.ingest.example.sentry.io/456`],
    ["a missing key", "https://o1.ingest.example.sentry.io/456"],
    ["a non-numeric project id", `https://${PUBLIC_KEY}@o1.example.test/abc`],
    ["a missing project id", `https://${PUBLIC_KEY}@o1.example.test`],
    [
      "a separator in the path",
      `https://${PUBLIC_KEY}@o1.example.test/a;b/456`,
    ],
    ["a comma in the path", `https://${PUBLIC_KEY}@o1.example.test/a,b/456`],
    ["not a URL", "not a dsn"],
  ])("throws a TypeError for %s without leaking the DSN", (_name, value) => {
    let thrown: unknown;
    try {
      sentryReportEndpointFromDsn(value);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TypeError);
    const { message } = thrown as TypeError;
    expect(message).toBe(
      "Sentry DSN must be an https URL with a public key, a numeric project id, and no separators or quotes in its path",
    );
    expect(message).not.toContain(value);
    expect(message).not.toContain(PUBLIC_KEY);
  });
});
