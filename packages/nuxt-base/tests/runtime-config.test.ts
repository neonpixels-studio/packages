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
      csp: { directives: {}, reportEndpoint: "" },
      public: {
        siteUrl: "",
        sentry: { dsn: "", environment: "development", scrubPatterns: [] },
      },
    });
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
  const SERVER_REPLACED_TEXT = [
    "process.env.SENTRY_DSN",
    "process.env.SENTRY_ENVIRONMENT",
    "process.env.SENTRY_SCRUB_PATTERNS",
  ];
  const LIBRARY_DIRECTORY = fileURLToPath(
    new URL("../shared/lib", import.meta.url),
  );

  function reachableFiles(entry: string, seen = new Set<string>()): string[] {
    if (seen.has(entry)) {
      return [];
    }
    seen.add(entry);
    const source = readFileSync(entry, "utf8");
    const relativeImports = [...source.matchAll(/from\s+"(\.[^"]+)"/g)].map(
      (match) => resolve(dirname(entry), match[1] ?? ""),
    );
    relativeImports.forEach((file) => reachableFiles(file, seen));
    return [...seen];
  }

  it("reaches no module that spells out a text nitro.replace rewrites", () => {
    const files = reachableFiles(resolve(LIBRARY_DIRECTORY, "index.ts"));
    expect(files.length).toBeGreaterThan(5);
    const offenders = files.filter((file) => {
      const source = readFileSync(file, "utf8");
      return SERVER_REPLACED_TEXT.some((text) => source.includes(text));
    });
    expect(offenders).toEqual([]);
  });

  it("still names the three replaced reads", () => {
    expect(SCRUB_PATTERNS_ENVIRONMENT_NAME).toBe(SERVER_REPLACED_TEXT[2]);
    expect(
      Object.keys(buildServerReplacements({ dsn: "", environment: "" })),
    ).toEqual(SERVER_REPLACED_TEXT.slice(0, 2));
  });
});
