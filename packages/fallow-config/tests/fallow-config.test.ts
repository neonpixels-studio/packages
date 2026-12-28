import { afterEach, describe, expect, it, vi } from "vitest";
import baseConfig from "../fallow.json" with { type: "json" };
import packageJson from "../package.json" with { type: "json" };
import {
  createProject,
  FALLOW_3_VERSIONS,
  FALLOW_TEST_TIMEOUT_MS,
  removeProjects,
  resolveConfig,
  runFallow,
  writeProjectFile,
  type Fallow,
} from "./consumer.ts";

const FALLOW_SCHEMA_URL = "https://fallow.tools/schema.json";

vi.setConfig({ testTimeout: FALLOW_TEST_TIMEOUT_MS });
afterEach(removeProjects);

// Run only from GitHub workflows (a reusable workflow's scripts-version input), which fallow does not trace to a dependency.
const WORKFLOW_ONLY_PACKAGE = "@neon-pixels/scripts";
const PRESET_IGNORED_PACKAGES = [
  "@neon-pixels/fallow-config",
  "@neon-pixels/prettier-config",
  WORKFLOW_ONLY_PACKAGE,
  "@neon-pixels/tsconfig",
];
// A dependency nothing in the fixture uses, the control case for every check.
const UNUSED_PACKAGE = "vue";
const UNUSED_DEPENDENCY_KEYS = [
  "unused_dependencies",
  "unused_dev_dependencies",
  "unused_optional_dependencies",
];

function createConsumerProject(consumerConfig: object): string {
  const projectDir = createProject(consumerConfig);
  writeConsumerSources(projectDir);
  return projectDir;
}

function writeConsumerSources(projectDir: string): void {
  const devDependencies = Object.fromEntries(
    [...PRESET_IGNORED_PACKAGES, UNUSED_PACKAGE].map((name) => [name, "*"]),
  );
  writeProjectFile(projectDir, "package.json", {
    name: "consumer",
    private: true,
    type: "module",
    prettier: "@neon-pixels/prettier-config",
    devDependencies,
  });
  writeProjectFile(projectDir, "tsconfig.json", {
    extends: "@neon-pixels/tsconfig",
  });
  writeProjectFile(projectDir, "src/index.ts", "export const value = 1;\n");
  writeProjectFile(
    projectDir,
    ".github/workflows/ci.yml",
    "name: ci\non: push\njobs:\n  deploy:\n    uses: neonpixels-studio/packages/.github/workflows/production-deploy-trigger.yml@main\n    with:\n      scripts-version: 0.0.0\n",
  );
}

function assertDependencyReport(
  report: Record<string, unknown>,
  stderr: string,
): void {
  const missingKeys = UNUSED_DEPENDENCY_KEYS.filter(
    (key) => !Array.isArray(report[key]),
  );
  if (missingKeys.length > 0) {
    throw new Error(
      `fallow report missing ${missingKeys.join(", ")}: ${stderr}`,
    );
  }
}

function findUnusedDependencies(fallow: Fallow, projectDir: string): string[] {
  const result = runFallow(fallow, projectDir, [
    "dead-code",
    "--format",
    "json",
    "--quiet",
  ]);
  if (!result.stdout) {
    throw new Error(`fallow dead-code produced no output: ${result.stderr}`);
  }
  const report = JSON.parse(result.stdout);
  assertDependencyReport(report, result.stderr);
  return UNUSED_DEPENDENCY_KEYS.flatMap((key) =>
    report[key].map(
      (finding: { package_name: string }) => finding.package_name,
    ),
  ).sort();
}

describe("base config file", () => {
  it("declares the fallow schema", () => {
    expect(baseConfig.$schema).toBe(FALLOW_SCHEMA_URL);
  });

  it("sets the duplicate and complexity thresholds", () => {
    expect(baseConfig.duplicates).toEqual({ minOccurrences: 3 });
    expect(baseConfig.health).toEqual({ maxCyclomatic: 20, maxCognitive: 15 });
  });

  it("lists the packages that are referenced only from config or workflow files", () => {
    expect(baseConfig.ignoreDependencies).toEqual(PRESET_IGNORED_PACKAGES);
  });

  it("holds nothing that is specific to one app", () => {
    expect(Object.keys(baseConfig).sort()).toEqual([
      "$schema",
      "duplicates",
      "health",
      "ignoreDependencies",
    ]);
  });
});

describe("package entry point", () => {
  it("ships the file that the default export points at", () => {
    expect(packageJson.exports["."]).toBe("./fallow.json");
    expect(packageJson.files).toContain("fallow.json");
  });
});

describe.each(FALLOW_3_VERSIONS)(
  "$dependency extended by a consumer through npm:",
  (fallow) => {
    it("applies the shared thresholds", () => {
      const projectDir = createConsumerProject({
        extends: fallow.presetExtends,
      });
      const resolved = resolveConfig(fallow, projectDir);

      expect(resolved.duplicates.minOccurrences).toBe(3);
      expect(resolved.health.maxCyclomatic).toBe(20);
      expect(resolved.health.maxCognitive).toBe(15);
    });

    it("keeps the consumer's own ignores alongside the shared thresholds", () => {
      const projectDir = createConsumerProject({
        extends: fallow.presetExtends,
        entry: ["server/index.ts"],
        ignoreDependencies: ["vue"],
        duplicates: { ignore: ["*.test.*"] },
      });
      const resolved = resolveConfig(fallow, projectDir);

      expect(resolved.entry).toEqual(["server/index.ts"]);
      expect(resolved.ignoreDependencies).toEqual([UNUSED_PACKAGE]);
      expect(resolved.duplicates.ignore).toEqual(["*.test.*"]);
      expect(resolved.duplicates.minOccurrences).toBe(3);
    });

    it("lets a consumer override a threshold", () => {
      const projectDir = createConsumerProject({
        extends: fallow.presetExtends,
        duplicates: { minOccurrences: 4 },
      });

      expect(resolveConfig(fallow, projectDir).duplicates.minOccurrences).toBe(
        4,
      );
    });

    it("keeps sibling health thresholds when a consumer overrides one", () => {
      const projectDir = createConsumerProject({
        extends: fallow.presetExtends,
        health: { maxCyclomatic: 25 },
      });
      const resolved = resolveConfig(fallow, projectDir);

      expect(resolved.health.maxCyclomatic).toBe(25);
      expect(resolved.health.maxCognitive).toBe(15);
    });
  },
);

describe.each(FALLOW_3_VERSIONS)(
  "$dependency unused dependency check on a consumer",
  (fallow) => {
    it("does not report config-only or workflow-only packages as unused", () => {
      const projectDir = createConsumerProject({
        extends: fallow.presetExtends,
      });
      const unused = findUnusedDependencies(fallow, projectDir);

      expect(unused).toEqual([UNUSED_PACKAGE]);
    });

    it("reports the config-only and workflow-only packages when the preset is not extended", () => {
      const projectDir = createConsumerProject({});
      const unused = findUnusedDependencies(fallow, projectDir);

      expect(unused).toEqual([
        "@neon-pixels/fallow-config",
        "@neon-pixels/prettier-config",
        WORKFLOW_ONLY_PACKAGE,
        UNUSED_PACKAGE,
      ]);
    });

    it("keeps the preset's packages used when the consumer repeats them", () => {
      const projectDir = createConsumerProject({
        extends: fallow.presetExtends,
        ignoreDependencies: [...PRESET_IGNORED_PACKAGES, UNUSED_PACKAGE],
      });

      expect(findUnusedDependencies(fallow, projectDir)).toEqual([]);
    });

    it("loses the preset's entries when the consumer sets its own list", () => {
      const projectDir = createConsumerProject({
        extends: fallow.presetExtends,
        ignoreDependencies: [UNUSED_PACKAGE],
      });

      expect(findUnusedDependencies(fallow, projectDir)).toEqual([
        "@neon-pixels/fallow-config",
        "@neon-pixels/prettier-config",
        WORKFLOW_ONLY_PACKAGE,
      ]);
    });
  },
);
