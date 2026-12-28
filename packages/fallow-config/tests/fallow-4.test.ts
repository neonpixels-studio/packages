import { afterEach, describe, expect, it, vi } from "vitest";
import fallow3Config from "../fallow.json" with { type: "json" };
import fallow4Config from "../fallow-4.json" with { type: "json" };
import packageJson from "../package.json" with { type: "json" };
import {
  createProject,
  FALLOW_3_VERSIONS,
  FALLOW_4_VERSIONS,
  FALLOW_FLOOR,
  FALLOW_TEST_TIMEOUT_MS,
  removeProjects,
  resolveConfig,
  runFallow,
} from "./consumer.ts";

// fallow 4 renamed most rules and split one. Left: fallow 3 name. Right: fallow 4 names.
const RENAMED_RULES: Record<string, string[]> = {
  "unused-files": ["unused-file"],
  "unused-exports": ["unused-export"],
  "unused-types": ["unused-type"],
  "unused-dependencies": ["unused-dependency"],
  "unused-enum-members": ["unused-enum-member"],
  "unused-class-members": ["unused-class-member"],
  "complexity-cyclomatic": ["high-cyclomatic-complexity"],
  "complexity-cognitive": ["high-cognitive-complexity"],
  "complexity-crap": ["high-crap-score"],
  "complexity-file-lines": ["long-file"],
  "unresolved-imports": ["unresolved-import"],
  "unlisted-dependencies": ["unlisted-dependency"],
  "duplicate-exports": ["duplicate-export"],
  "circular-dependencies": ["circular-dependency"],
  "boundary-violation": [
    "boundary-violation",
    "boundary-call-violation",
    "boundary-coverage",
  ],
  "unresolved-catalog-references": ["unresolved-catalog-reference"],
  "misconfigured-dependency-overrides": ["misconfigured-dependency-override"],
  "route-collision": ["route-collision"],
  "dynamic-segment-name-conflict": ["dynamic-segment-name-conflict"],
};
const CONFIG_ERROR_STATUS = 2;

vi.setConfig({ testTimeout: FALLOW_TEST_TIMEOUT_MS });
afterEach(removeProjects);

function errorRules(rules: Record<string, string>): string[] {
  return Object.keys(rules).filter((rule) => rules[rule] === "error");
}

describe("the two preset files", () => {
  it("share every setting apart from the renamed key and the severities", () => {
    const { duplicates, ...shared3 } = fallow3Config;
    const { duplication, rules, ...shared4 } = fallow4Config;

    expect(shared4).toEqual(shared3);
    expect(duplication).toEqual(duplicates);
    expect(new Set(Object.values(rules))).toEqual(new Set(["error"]));
    expect(Object.keys(rules).sort()).toEqual(
      Object.values(RENAMED_RULES).flat().sort(),
    );
  });

  it("are both published", () => {
    expect(packageJson.exports["./fallow-4.json"]).toBe("./fallow-4.json");
    expect(packageJson.files).toContain("fallow-4.json");
  });

  it("are tested from the lowest fallow version the peer range allows", () => {
    expect(packageJson.peerDependencies.fallow).toBe(">=3.45.0 <5");
    expect(packageJson.devDependencies["fallow-floor"]).toBe(
      "npm:fallow@3.45.0",
    );
    expect(packageJson.devDependencies["fallow-4-floor"]).toBe(
      "npm:fallow@4.0.0",
    );
  });
});

describe.each(FALLOW_4_VERSIONS)(
  "fallow-4.json extended by a consumer on $dependency",
  (fallow4) => {
    it("applies the shared settings", () => {
      const projectDir = createProject({ extends: fallow4.presetExtends });
      const resolved = resolveConfig(fallow4, projectDir);

      expect(resolved.duplication.minOccurrences).toBe(3);
      expect(resolved.health.maxCyclomatic).toBe(20);
      expect(resolved.health.maxCognitive).toBe(15);
      expect(resolved.ignoreDependencies).toEqual(
        fallow4Config.ignoreDependencies,
      );
    });

    it("keeps the other severities when a consumer overrides one", () => {
      const projectDir = createProject({
        extends: fallow4.presetExtends,
        rules: { "unused-file": "warn" },
      });
      const { rules } = resolveConfig(fallow4, projectDir);

      expect(rules["unused-file"]).toBe("warn");
      expect(rules["high-cyclomatic-complexity"]).toBe("error");
    });

    it.each(FALLOW_3_VERSIONS)(
      "keeps every rule that fails on $dependency as an error",
      (fallow3) => {
        const rules3 = resolveConfig(
          fallow3,
          createProject({ extends: fallow3.presetExtends }),
        ).rules;
        const rules4 = resolveConfig(
          fallow4,
          createProject({ extends: fallow4.presetExtends }),
        ).rules;
        const expected = errorRules(rules3).flatMap(
          (rule) => RENAMED_RULES[rule] ?? [`no fallow 4 name for ${rule}`],
        );

        expect(expected).toContain("unused-file");
        expect(errorRules(rules4)).toEqual(expect.arrayContaining(expected));
      },
    );

    it("is needed because fallow 4 rejects the fallow 3 file", () => {
      const projectDir = createProject({
        extends: FALLOW_FLOOR.presetExtends,
      });
      const result = runFallow(fallow4, projectDir, ["config", "show"]);

      expect(result.status).toBe(CONFIG_ERROR_STATUS);
      expect(result.stdout + result.stderr).toContain(
        "duplicates was removed in v4",
      );
    });
  },
);
