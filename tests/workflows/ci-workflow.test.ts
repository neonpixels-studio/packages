import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CI_WORKFLOW = readFileSync(
  fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)),
  "utf-8",
).replaceAll("\r\n", "\n");

const GITLEAKS_WORKFLOW = readFileSync(
  fileURLToPath(
    new URL("../../.github/workflows/gitleaks.yml", import.meta.url),
  ),
  "utf-8",
).replaceAll("\r\n", "\n");

function pinnedValue(workflow: string, name: string): string | undefined {
  return new RegExp(`^\\s*${name}:\\s*(\\S+)\\s*$`, "m").exec(workflow)?.[1];
}

describe("ci workflow", () => {
  it.each(["ci", "gitleaks", "dependency-audit"])(
    "defines the %s job",
    (job) => {
      expect(CI_WORKFLOW).toMatch(new RegExp(`^  ${job}:$`, "m"));
    },
  );

  it("declares read-only contents permissions", () => {
    expect(CI_WORKFLOW).toMatch(/^permissions:\n {2}contents: read$/m);
  });

  it("cancels superseded runs", () => {
    expect(CI_WORKFLOW).toContain(
      "cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
    );
  });

  it("gives every push its own concurrency group so none is cancelled", () => {
    expect(CI_WORKFLOW).toContain(
      "github.event.pull_request.number || github.sha",
    );
  });

  it.each(["gitleaks", "dependency-audit"])(
    "calls the reusable %s workflow",
    (name) => {
      expect(CI_WORKFLOW).toContain(`uses: ./.github/workflows/${name}.yml`);
    },
  );

  it("pins the audit gate version for the reusable audit", () => {
    expect(CI_WORKFLOW).toMatch(/^ {6}scripts-version: \d+\.\d+\.\d+$/m);
  });

  it("checks action pinning with the shared check", () => {
    expect(CI_WORKFLOW).toContain("pnpm exec np-check-action-pinning");
  });

  it.each(["GITLEAKS_VERSION", "GITLEAKS_SHA256"])(
    "installs gitleaks with the same %s as the reusable workflow",
    (name) => {
      const pinned = pinnedValue(GITLEAKS_WORKFLOW, name);
      expect(pinned).toBeTruthy();
      expect(pinnedValue(CI_WORKFLOW, name)).toBe(pinned);
    },
  );

  it("verifies the gitleaks tarball checksum like the reusable workflow", () => {
    expect(CI_WORKFLOW).toContain("sha256sum --check -");
    expect(GITLEAKS_WORKFLOW).toContain("sha256sum --check -");
  });

  it("requires the gitleaks binary for the template tests", () => {
    expect(CI_WORKFLOW).toContain('REQUIRE_GITLEAKS: "1"');
  });

  it("installs gitleaks before the test step that requires it", () => {
    const installIndex = CI_WORKFLOW.indexOf("- name: Install gitleaks");
    const testIndex = CI_WORKFLOW.indexOf("- run: pnpm test:ci");
    const nextStepIndex = CI_WORKFLOW.indexOf("- ", testIndex + 1);
    expect(installIndex).toBeGreaterThan(-1);
    expect(installIndex).toBeLessThan(testIndex);
    expect(CI_WORKFLOW.slice(testIndex, nextStepIndex)).toContain(
      'REQUIRE_GITLEAKS: "1"',
    );
  });
});
