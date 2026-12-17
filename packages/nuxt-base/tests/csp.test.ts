import { describe, expect, it } from "vitest";
import {
  assertNoUnsafeScriptSources,
  buildCspHeaders,
  isReportOnlyEnabled,
} from "../shared/lib/csp.ts";

const CLERK_KEY = `pk_test_${Buffer.from("clerk.example.invalid$").toString("base64")}`;
const NONCE = "YWJjZGVmZ2hpamtsbW5vcA==";

function config(overrides: {
  directives?: Record<string, string[]>;
  reportEndpoint?: string;
  reportOnly?: boolean;
  public?: Record<string, unknown>;
}) {
  return {
    csp: {
      directives: overrides.directives ?? {},
      reportEndpoint: overrides.reportEndpoint ?? "",
      reportOnly: overrides.reportOnly ?? false,
    },
    public: overrides.public ?? {},
  };
}

function policyOf(
  settings: Parameters<typeof config>[0],
  options: { nonce?: string; development?: boolean } = {},
): string {
  const headers = buildCspHeaders(config(settings), {
    development: false,
    ...options,
  });
  return headers["Content-Security-Policy"] ?? "";
}

describe("buildCspHeaders", () => {
  it("puts the nonce in script-src and never allows unsafe-inline there", () => {
    const policy = policyOf({}, { nonce: NONCE });
    expect(policy).toMatch(new RegExp(`script-src [^;]*'nonce-${NONCE}'`));
    expect(policy).not.toMatch(/script-src [^;]*'unsafe-inline'/);
  });

  it("sends no nonce when none is given", () => {
    expect(policyOf({})).not.toContain("nonce-");
  });

  it("reads the Clerk key, Sentry DSN, and analytics id from the public config", () => {
    const policy = policyOf({
      public: {
        clerk: { publishableKey: CLERK_KEY },
        sentry: { dsn: "https://key@sentry.example.invalid/1" },
        analytics: { measurementId: "G-FIXTURE01" },
      },
    });
    expect(policy).toContain("https://clerk.example.invalid");
    expect(policy).toContain("sentry.example.invalid");
    expect(policy).toContain("https://www.googletagmanager.com");
  });

  it("leaves Clerk and analytics out when they are not configured", () => {
    const policy = policyOf({ public: { sentry: { dsn: "" } } });
    expect(policy).not.toContain("clerk.example.invalid");
    expect(policy).not.toContain("googletagmanager");
  });

  it("allows the development server's needs only in development", () => {
    expect(policyOf({}, { development: true })).toContain("'unsafe-eval'");
    expect(policyOf({})).not.toContain("'unsafe-eval'");
  });

  it("merges app directives into the layer's", () => {
    const policy = policyOf({
      directives: {
        "img-src": ["https://images.example.invalid"],
        "frame-src": ["https://frames.example.invalid"],
      },
    });
    expect(policy).toMatch(/img-src [^;]*'self'[^;]*https:\/\/images\.example/);
    expect(policy).toContain("https://frames.example.invalid");
  });

  it("rejects unsafe script sources that arrive through the runtime config", () => {
    expect(() =>
      buildCspHeaders(
        config({ directives: { "script-src": ["'unsafe-eval'"] } }),
        {
          development: false,
        },
      ),
    ).toThrow("script-src allows 'unsafe-eval'");
  });

  it("starts an app's script-src-elem from script-src so it keeps the nonce", () => {
    const policy = policyOf(
      { directives: { "script-src-elem": ["https://cdn.example.invalid"] } },
      { nonce: NONCE },
    );
    const elementDirective =
      policy.split("; ").find((part) => part.startsWith("script-src-elem ")) ??
      "";
    expect(elementDirective).toContain("'self'");
    expect(elementDirective).toContain("https://cdn.example.invalid");
    expect(elementDirective).toContain(`'nonce-${NONCE}'`);
  });

  it("includes the app's script-src additions in an inherited script-src-elem", () => {
    const policy = policyOf({
      directives: {
        "script-src": ["https://a.example.invalid"],
        "script-src-elem": ["https://b.example.invalid"],
      },
    });
    const elementDirective =
      policy.split("; ").find((part) => part.startsWith("script-src-elem ")) ??
      "";
    expect(elementDirective).toContain("https://a.example.invalid");
    expect(elementDirective).toContain("https://b.example.invalid");
  });

  it("throws for a directive that is not a list of sources", () => {
    expect(() =>
      buildCspHeaders(
        config({ directives: { "script-src": "'self'" } as never }),
        { development: false },
      ),
    ).toThrow('csp.directives["script-src"] must be an array of strings');
    expect(() =>
      buildCspHeaders(config({ directives: { "script-src": [1] } as never }), {
        development: false,
      }),
    ).toThrow("must be an array of strings");
  });

  it("adds reporting only when an endpoint is set", () => {
    const withEndpoint = buildCspHeaders(
      config({ reportEndpoint: "/csp-report" }),
      { development: false },
    );
    expect(withEndpoint["Content-Security-Policy"]).toContain(
      "report-uri /csp-report",
    );
    expect(withEndpoint["Reporting-Endpoints"]).toBe(
      'csp-endpoint="/csp-report"',
    );
    const without = buildCspHeaders(config({}), { development: false });
    expect(Object.keys(without)).toEqual(["Content-Security-Policy"]);
  });
});

describe("buildCspHeaders report-only mode", () => {
  const ENFORCED = "Content-Security-Policy";
  const REPORT_ONLY = "Content-Security-Policy-Report-Only";

  it("sends the enforced header only, by default", () => {
    const headers = buildCspHeaders(config({}), { development: false });
    expect(Object.keys(headers)).toEqual([ENFORCED]);
  });

  it("sends the report-only header and never the enforced one", () => {
    const headers = buildCspHeaders(config({ reportOnly: true }), {
      development: false,
    });
    expect(Object.keys(headers)).toEqual([REPORT_ONLY]);
  });

  it("sends the same policy in both modes, nonce included", () => {
    const options = { development: false, nonce: NONCE };
    const enforced = buildCspHeaders(config({}), options);
    const reportOnly = buildCspHeaders(config({ reportOnly: true }), options);
    expect(reportOnly[REPORT_ONLY]).toBe(enforced[ENFORCED]);
    expect(reportOnly[REPORT_ONLY]).toContain(`'nonce-${NONCE}'`);
  });

  it("keeps reporting identical in both modes", () => {
    const settings = { reportEndpoint: "/csp-report" };
    const enforced = buildCspHeaders(config(settings), { development: false });
    const reportOnly = buildCspHeaders(
      config({ ...settings, reportOnly: true }),
      {
        development: false,
      },
    );
    expect(Object.keys(reportOnly).sort()).toEqual(
      [REPORT_ONLY, "Reporting-Endpoints"].sort(),
    );
    expect(reportOnly[REPORT_ONLY]).toContain("report-uri /csp-report");
    expect(reportOnly[REPORT_ONLY]).toBe(enforced[ENFORCED]);
    expect(reportOnly["Reporting-Endpoints"]).toBe(
      enforced["Reporting-Endpoints"],
    );
  });

  it("treats a runtime-parsed 1 as report-only", () => {
    const headers = buildCspHeaders(config({ reportOnly: 1 as never }), {
      development: false,
    });
    expect(Object.keys(headers)).toEqual([REPORT_ONLY]);
  });

  it("enforces when the flag is missing from the runtime config", () => {
    const headers = buildCspHeaders(
      { csp: { directives: {}, reportEndpoint: "" }, public: {} } as never,
      { development: false },
    );
    expect(Object.keys(headers)).toEqual([ENFORCED]);
  });
});

describe("isReportOnlyEnabled", () => {
  it.each([[true], [1]])("enables for the runtime-parsed %j", (value) => {
    expect(isReportOnlyEnabled(value)).toBe(true);
  });

  it.each([[false], [0], [null]])("stays enforced for %j", (value) => {
    expect(isReportOnlyEnabled(value)).toBe(false);
  });

  it.each([["true"], ["TRUE"], [" 1 "]])("enables for %j", (value) => {
    expect(isReportOnlyEnabled(value)).toBe(true);
  });

  it.each([[undefined], [""], ["false"], ["0"], ["yes"]])(
    "stays enforced for %j",
    (value) => {
      expect(isReportOnlyEnabled(value)).toBe(false);
    },
  );
});

describe("assertNoUnsafeScriptSources", () => {
  it.each([
    ["script-src", "'unsafe-inline'"],
    ["script-src", "'unsafe-eval'"],
    ["script-src-elem", "'unsafe-inline'"],
    ["script-src-attr", "'unsafe-inline'"],
    ["SCRIPT-SRC", "'UNSAFE-INLINE'"],
  ])("throws naming %s when it allows %s", (directive, source) => {
    expect(() =>
      assertNoUnsafeScriptSources({
        [directive]: ["https://ok.example.invalid", source],
      }),
    ).toThrow(`${directive} allows ${source}`);
  });

  it("accepts ordinary sources and unsafe-inline in style-src", () => {
    expect(() =>
      assertNoUnsafeScriptSources({
        "script-src": ["https://ok.example.invalid"],
        "style-src": ["'unsafe-inline'"],
      }),
    ).not.toThrow();
  });

  it("accepts a missing map", () => {
    expect(() => assertNoUnsafeScriptSources(undefined)).not.toThrow();
  });
});
