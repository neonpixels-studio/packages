import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SCRUB_PATTERNS_ENVIRONMENT_NAME,
  buildRuntimeConfig,
  buildServerReplacements,
} from "../shared/lib/runtime-config.ts";

describe("buildRuntimeConfig", () => {
  it("returns empty strings when nothing is set", () => {
    expect(buildRuntimeConfig({})).toEqual({
      databaseUrl: "",
      csp: { directives: {}, reportEndpoint: "", reportOnly: false },
      public: {
        siteUrl: "",
        sentry: { dsn: "", environment: "development", scrubPatterns: [] },
      },
    });
  });

  it("reads csp.reportOnly from NUXT_CSP_REPORT_ONLY", () => {
    expect(
      buildRuntimeConfig({ NUXT_CSP_REPORT_ONLY: "true" }).csp.reportOnly,
    ).toBe(true);
    expect(
      buildRuntimeConfig({ NUXT_CSP_REPORT_ONLY: "1" }).csp.reportOnly,
    ).toBe(true);
    expect(
      buildRuntimeConfig({ NUXT_CSP_REPORT_ONLY: "false" }).csp.reportOnly,
    ).toBe(false);
  });

  it("prefers E2E_DATABASE_URL over DATABASE_URL", () => {
    const config = buildRuntimeConfig({
      E2E_DATABASE_URL: "e2e-url",
      DATABASE_URL: "plain-url",
    });
    expect(config.databaseUrl).toBe("e2e-url");
  });

  it("falls back to DATABASE_URL", () => {
    expect(buildRuntimeConfig({ DATABASE_URL: "plain-url" }).databaseUrl).toBe(
      "plain-url",
    );
  });

  it("reads the site URL and DSN", () => {
    const config = buildRuntimeConfig({
      NUXT_PUBLIC_SITE_URL: "https://example.com",
      SENTRY_DSN: "https://key@example.invalid/1",
    });
    expect(config.public.siteUrl).toBe("https://example.com");
    expect(config.public.sentry.dsn).toBe("https://key@example.invalid/1");
  });

  it.each([
    [{ CONTEXT: "production" }, "production"],
    [{ CONTEXT: "deploy-preview" }, "preview"],
    [{ CONTEXT: "production", E2E_DATABASE_URL: "x" }, "e2e"],
    [{}, "development"],
  ])("resolves the Sentry environment for %j", (environment, expected) => {
    expect(buildRuntimeConfig(environment).public.sentry.environment).toBe(
      expected,
    );
  });
});

describe("buildServerReplacements", () => {
  it("returns string literals for the two process.env reads", () => {
    expect(
      buildServerReplacements({
        dsn: "https://k@example.invalid/1",
        environment: "preview",
      }),
    ).toEqual({
      "process.env.SENTRY_DSN": '"https://k@example.invalid/1"',
      "process.env.SENTRY_ENVIRONMENT": '"preview"',
    });
  });

  it("replaces an empty DSN with an empty literal", () => {
    expect(
      buildServerReplacements({ dsn: "", environment: "development" })[
        "process.env.SENTRY_DSN"
      ],
    ).toBe('""');
  });
});

describe("the ./build entry", () => {
  const DSN_READ = "process.env.SENTRY_DSN";
  const ENVIRONMENT_READ = "process.env.SENTRY_ENVIRONMENT";
  const SCRUB_PATTERNS_READ = "process.env.SENTRY_SCRUB_PATTERNS";
  const SERVER_REPLACED_TEXT = [
    DSN_READ,
    ENVIRONMENT_READ,
    SCRUB_PATTERNS_READ,
  ];
  const LIBRARY_DIRECTORY = fileURLToPath(
    new URL("../shared/lib", import.meta.url),
  );
  const IMPORT_PATTERN = /(?:from\s+|import\s*\(?\s*)["'](\.[^"']+)["']/g;

  function relativeImports(file: string): string[] {
    const source = readFileSync(file, "utf8");
    return [...source.matchAll(IMPORT_PATTERN)].flatMap((match) =>
      match[1] ? [resolve(dirname(file), match[1])] : [],
    );
  }

  function collectReachable(file: string, seen: Set<string>): void {
    if (seen.has(file)) {
      return;
    }
    seen.add(file);
    relativeImports(file).forEach((imported) =>
      collectReachable(imported, seen),
    );
  }

  function reachableFiles(entry: string): string[] {
    const seen = new Set<string>();
    collectReachable(entry, seen);
    return [...seen];
  }

  it("reaches no module that spells out a text nitro.replace rewrites", () => {
    const files = reachableFiles(resolve(LIBRARY_DIRECTORY, "index.ts"));
    expect(files).toEqual(
      expect.arrayContaining([
        resolve(LIBRARY_DIRECTORY, "runtime-config.ts"),
        resolve(LIBRARY_DIRECTORY, "scrub-patterns.ts"),
      ]),
    );
    const offenders = files.filter((file) => {
      const source = readFileSync(file, "utf8");
      return SERVER_REPLACED_TEXT.some((text) => source.includes(text));
    });
    expect(offenders).toEqual([]);
  });

  it("still names the three replaced reads", () => {
    expect(SCRUB_PATTERNS_ENVIRONMENT_NAME).toBe(SCRUB_PATTERNS_READ);
    expect(
      Object.keys(buildServerReplacements({ dsn: "", environment: "" })),
    ).toEqual([DSN_READ, ENVIRONMENT_READ]);
  });
});
