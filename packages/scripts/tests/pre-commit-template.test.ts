import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const TEMPLATE_URL = new URL(
  "../templates/base/.husky/pre-commit",
  import.meta.url,
);
const MINIMUM_GITLEAKS_VERSION = "8.25.0";

function readTemplate(): string {
  return readFileSync(TEMPLATE_URL, "utf8");
}

function readGitleaksCall(): string {
  const call = readTemplate()
    .split("\n")
    .find((line) => line.startsWith("gitleaks git "));
  if (!call) {
    throw new Error("gitleaks call not found in pre-commit template");
  }
  return call;
}

describe("synced pre-commit template", () => {
  it("shows where a secret was found without printing it", () => {
    const call = readGitleaksCall();
    expect(call).toContain("--verbose");
    expect(call).toContain("--redact");
  });

  it("still scans only staged files with the repo config", () => {
    const call = readGitleaksCall();
    expect(call).toContain("--staged");
    expect(call).toContain("--config .gitleaks.toml");
  });

  it("warns, names the minimum gitleaks version, and exits 0 when gitleaks is missing", () => {
    const template = readTemplate();
    const guard = template.slice(
      template.indexOf("if ! command -v gitleaks"),
      template.indexOf("fi\n", template.indexOf("if ! command -v gitleaks")),
    );
    expect(guard).toContain(MINIMUM_GITLEAKS_VERSION);
    expect(guard).toContain("exit 0");
  });
});
