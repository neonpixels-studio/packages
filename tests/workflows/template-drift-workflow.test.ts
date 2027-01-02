import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  inputNames,
  readText,
  runScript,
  stepBlocks,
  stepScript,
  withTemporaryDirectory,
  type ScriptRun,
} from "./helpers.ts";

const text = readText(".github/workflows/template-drift.yml");
const CHECK_STEP = "Check synced templates for drift";
const DRIFT_LINE = "np-sync-templates: .nvmrc differs from the template:";

// Stands in for the installed bin: it prints its arguments and a drift line,
// then exits with the given status.
function installFakeBin(directory: string, status: number): void {
  const binDirectory = join(directory, "node_modules", ".bin");
  mkdirSync(binDirectory, { recursive: true });
  const bin = join(binDirectory, "np-sync-templates");
  writeFileSync(
    bin,
    `#!/bin/bash\necho "arguments: $*"\necho "${DRIFT_LINE}" >&2\nexit ${status}\n`,
  );
  chmodSync(bin, 0o755);
}

function runCheck(installedStatus: number | null): ScriptRun {
  return withTemporaryDirectory("np-template-drift-", (directory) => {
    if (installedStatus !== null) {
      installFakeBin(directory, installedStatus);
    }
    return runScript(
      stepScript(text, CHECK_STEP),
      { STACK: "vitepress" },
      { npx: "exit 0" },
      directory,
    );
  });
}

describe("reusable template-drift workflow inputs", () => {
  it("takes the package manager, stack, and Node version file", () => {
    expect(inputNames(text)).toEqual([
      "package-manager",
      "stack",
      "node-version-file",
    ]);
  });

  function validate(packageManager: string, stack: string): number {
    return runScript(stepScript(text, "Validate inputs"), {
      PACKAGE_MANAGER: packageManager,
      STACK: stack,
    }).status;
  }

  it.each([
    ["npm", "nuxt"],
    ["pnpm", "vitepress"],
    ["pnpm", "node"],
  ])("accepts %s with the %s stack", (packageManager, stack) => {
    expect(validate(packageManager, stack)).toBe(0);
  });

  it.each([
    ["yarn", "nuxt"],
    ["npm", ""],
    ["npm", "next"],
    ["pnpm", "node && echo pwned"],
  ])("rejects %s with the %s stack", (packageManager, stack) => {
    expect(validate(packageManager, stack)).toBe(1);
  });
});

describe("reusable template-drift workflow install", () => {
  function install(packageManager: string): ScriptRun {
    return runScript(
      stepScript(text, "Install dependencies"),
      { PACKAGE_MANAGER: packageManager },
      { npm: "", pnpm: "" },
    );
  }

  it("installs an npm caller from its lockfile without install scripts", () => {
    const { calls } = install("npm");
    expect(calls.npm).toEqual(["ci --ignore-scripts --no-audit --no-fund"]);
    expect(calls.pnpm).toEqual([]);
  });

  it("installs a pnpm caller from its lockfile without install scripts", () => {
    const { calls } = install("pnpm");
    expect(calls.pnpm).toEqual(["install --frozen-lockfile --ignore-scripts"]);
    expect(calls.npm).toEqual([]);
  });

  it("sets up the caller's pnpm only for pnpm callers", () => {
    const step = stepBlocks(text).find((block) =>
      block.includes("pnpm/action-setup@"),
    );
    expect(step).toContain("if: inputs.package-manager == 'pnpm'");
  });
});

describe("reusable template-drift workflow check", () => {
  it("runs the installed bin with the caller's stack in check mode", () => {
    const result = runCheck(0);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("arguments: --stack vitepress --check");
  });

  it("fails and keeps the diff output when a template has drifted", () => {
    const result = runCheck(1);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(DRIFT_LINE);
  });

  it("fails without fetching anything when the bin is not installed", () => {
    const result = runCheck(null);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("np-sync-templates is not installed");
    expect(result.calls.npx).toEqual([]);
  });
});
