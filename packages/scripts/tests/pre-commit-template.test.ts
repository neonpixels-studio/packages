import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TEMPLATE_URL = new URL(
  "../templates/base/.husky/pre-commit",
  import.meta.url,
);
const README_URL = new URL("../README.md", import.meta.url);
const MINIMUM_GITLEAKS_VERSION = "8.25.0";

function readTemplate(): string {
  return readFileSync(TEMPLATE_URL, "utf8");
}

function readGitleaksTokens(): string[] {
  const call = readTemplate()
    .split("\n")
    .find((line) => line.startsWith("gitleaks git "));
  if (!call) {
    throw new Error("gitleaks call not found in pre-commit template");
  }
  return call.split(/\s+/);
}

describe("synced pre-commit template", () => {
  it("shows where a secret was found without printing it", () => {
    const tokens = readGitleaksTokens();
    expect(tokens).toContain("--verbose");
    expect(tokens).toContain("--redact");
  });

  it("still scans only staged files with the repo config", () => {
    const tokens = readGitleaksTokens();
    expect(tokens).toContain("--staged");
    const configIndex = tokens.indexOf("--config");
    expect(configIndex).toBeGreaterThan(-1);
    expect(tokens[configIndex + 1]).toBe(".gitleaks.toml");
  });

  it("warns on stderr, names the minimum gitleaks version, and exits 0 when gitleaks is missing", () => {
    const result = spawnSync("/bin/sh", [fileURLToPath(TEMPLATE_URL)], {
      env: { PATH: "/nonexistent" },
      encoding: "utf8",
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("SKIPPED");
    expect(result.stderr).toContain(MINIMUM_GITLEAKS_VERSION);
  });

  it("states the same minimum version in the README", () => {
    const readme = readFileSync(README_URL, "utf8");
    expect(readme).toContain(`gitleaks ${MINIMUM_GITLEAKS_VERSION} or newer`);
  });
});
