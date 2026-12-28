import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import baseConfig from "../fallow.json" with { type: "json" };
import {
  ALL_VERSIONS,
  createProject,
  FALLOW_4_VERSIONS,
  FALLOW_TEST_TIMEOUT_MS,
  PACKAGE_NAME,
  removeProjects,
  runFallow,
  writeProjectFile,
  type Fallow,
} from "./consumer.ts";

const FAILED_GATE_STATUS = 1;
// High enough that the CRAP score cannot be what fails a complexity fixture.
const UNREACHABLE_CRAP_LIMIT = 100_000;
const WITHOUT_CRAP = { health: { maxCrap: UNREACHABLE_CRAP_LIMIT } };
const UNUSED_PACKAGE = "vue";

type Fixture = Record<string, string>;

const CLEAN_FIXTURE: Fixture = {
  "src/index.ts": "export const value = 1;\n",
};

function switchFunction(caseCount: number): string {
  const cases = Array.from(
    { length: caseCount },
    (_, index) => `    case ${index}:\n      return ${index + 1};\n`,
  ).join("");
  return `export function pick(input: number): number {\n  switch (input) {\n${cases}    default:\n      return 0;\n  }\n}\n`;
}

// Six nested conditions: cognitive complexity 21, cyclomatic complexity 7.
const NESTED_FUNCTION = `export function deep(flags: boolean[]): number {
  if (flags[0]) {
    if (flags[1]) {
      if (flags[2]) {
        if (flags[3]) {
          if (flags[4]) {
            if (flags[5]) {
              return 1;
            }
          }
        }
      }
    }
  }
  return 0;
}
`;

function duplicatedFunction(name: string): string {
  return `export function ${name}(rows: number[]): number {
  let total = 0;
  const seen = new Set<number>();
  for (const row of rows) {
    seen.add(row);
    total += row * 2;
    total -= row / 3;
    total += seen.size * 7;
  }
  const average = total / rows.length;
  const rounded = Math.round(average * 100) / 100;
  return rounded + seen.size;
}
`;
}

const DUPLICATION_FIXTURE: Fixture = {
  "src/index.ts":
    'export { first } from "./first";\nexport { second } from "./second";\nexport { third } from "./third";\n',
  "src/first.ts": duplicatedFunction("first"),
  "src/second.ts": duplicatedFunction("second"),
  "src/third.ts": duplicatedFunction("third"),
};

const CIRCULAR_FIXTURE: Fixture = {
  "src/index.ts": 'export { first } from "./first";\n',
  "src/first.ts":
    'import { second } from "./second";\nexport const first = (): unknown => second;\n',
  "src/second.ts":
    'import { first } from "./first";\nexport const second = (): unknown => first;\n',
};

const BROKEN_LIMITS = [
  {
    limit: "cyclomatic complexity over 20",
    rule: /cyclomatic/,
    config: WITHOUT_CRAP,
    fixture: { "src/index.ts": switchFunction(20) },
  },
  {
    limit: "cognitive complexity over 15",
    rule: /cognitive/,
    config: WITHOUT_CRAP,
    fixture: { "src/index.ts": NESTED_FUNCTION },
  },
  {
    limit: "CRAP score",
    rule: /CRAP/,
    config: {},
    fixture: { "src/index.ts": switchFunction(6) },
  },
  {
    limit: "unused export",
    rule: /Unused exports/i,
    config: {},
    fixture: {
      "src/index.ts":
        'import { used } from "./helper";\nexport const value = used;\n',
      "src/helper.ts": "export const used = 1;\nexport const unused = 2;\n",
    },
  },
  {
    limit: "unused file",
    rule: /Unused files/i,
    config: {},
    fixture: {
      ...CLEAN_FIXTURE,
      "src/orphan.ts": "export const orphan = 1;\n",
    },
  },
  {
    limit: "circular dependency",
    rule: /Circular dependencies/i,
    config: {},
    fixture: CIRCULAR_FIXTURE,
  },
];

vi.setConfig({ testTimeout: FALLOW_TEST_TIMEOUT_MS });
afterEach(removeProjects);

function installManifest(projectDir: string, name: string): void {
  writeProjectFile(projectDir, `node_modules/${name}/package.json`, {
    name,
    version: "1.0.0",
  });
}

function createFixture(
  consumerConfig: object,
  fixture: Fixture,
  dependencies: string[] = [],
): string {
  const projectDir = createProject(consumerConfig);
  writeProjectFile(projectDir, "package.json", {
    name: "consumer",
    private: true,
    type: "module",
    main: "src/index.ts",
    dependencies: Object.fromEntries(
      dependencies.map((name) => [name, "1.0.0"]),
    ),
  });
  for (const [path, content] of Object.entries(fixture)) {
    writeProjectFile(projectDir, path, content);
  }
  return projectDir;
}

function runGates(fallow: Fallow, projectDir: string) {
  return runFallow(fallow, projectDir, ["--no-cache"]);
}

// fallow 4 applies an unattended fix only from a saved preview.
function runFix(fallow: Fallow, projectDir: string) {
  if (fallow.major === 3) {
    return runFallow(fallow, projectDir, ["fix", "--yes"]);
  }
  const preview = runFallow(fallow, projectDir, [
    "fix",
    "--dry-run",
    "--format",
    "json",
    "--quiet",
  ]);
  if (preview.status !== 0) {
    throw new Error(`fallow fix preview failed: ${preview.stderr}`);
  }
  writeProjectFile(projectDir, "plan.json", preview.stdout);
  return runFallow(fallow, projectDir, ["fix", "--plan", "plan.json"]);
}

function fixDependencies(fallow: Fallow, consumerConfig: object): string[] {
  const dependencies = [...baseConfig.ignoreDependencies, UNUSED_PACKAGE];
  const projectDir = createFixture(consumerConfig, CLEAN_FIXTURE, dependencies);
  // fallow 4 keeps a dependency when installed manifests are missing.
  // The preset's own package is already installed.
  for (const name of dependencies.filter((name) => name !== PACKAGE_NAME)) {
    installManifest(projectDir, name);
  }
  const result = runFix(fallow, projectDir);
  if (result.status !== 0) {
    throw new Error(`fallow fix failed: ${result.stderr}`);
  }
  const manifest = readFileSync(join(projectDir, "package.json"), "utf8");
  return Object.keys(JSON.parse(manifest).dependencies ?? {}).sort();
}

describe.each(ALL_VERSIONS)("$dependency gates with the preset", (fallow) => {
  const presetConfig = { extends: fallow.presetExtends };

  it("passes a clean project", () => {
    const projectDir = createFixture(presetConfig, CLEAN_FIXTURE);

    expect(runGates(fallow, projectDir).status).toBe(0);
  });

  it.each(BROKEN_LIMITS)("fails on $limit", ({ rule, config, fixture }) => {
    const projectDir = createFixture({ ...presetConfig, ...config }, fixture);
    const result = runGates(fallow, projectDir);

    expect(result.status).toBe(FAILED_GATE_STATUS);
    expect(result.stdout).toMatch(rule);
  });

  it("fails on an unused dependency", () => {
    const projectDir = createFixture(presetConfig, CLEAN_FIXTURE, [
      UNUSED_PACKAGE,
    ]);
    const result = runGates(fallow, projectDir);

    expect(result.status).toBe(FAILED_GATE_STATUS);
    expect(result.stdout).toContain(UNUSED_PACKAGE);
  });

  it("reports duplication without failing", () => {
    const projectDir = createFixture(presetConfig, DUPLICATION_FIXTURE);
    const result = runGates(fallow, projectDir);

    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/1 clone group/);
  });

  it("keeps the preset's packages when fallow fix removes unused ones", () => {
    expect(fixDependencies(fallow, presetConfig)).toEqual(
      [...baseConfig.ignoreDependencies].sort(),
    );
  });

  it("removes those packages when the preset is not extended", () => {
    expect(fixDependencies(fallow, {})).toEqual([]);
  });
});

describe.each(FALLOW_4_VERSIONS)(
  "circular dependencies on $dependency",
  (fallow) => {
    const presetConfig = { extends: fallow.presetExtends };

    it("are no longer part of dead-code", () => {
      const projectDir = createFixture(presetConfig, CIRCULAR_FIXTURE);

      expect(runFallow(fallow, projectDir, ["dead-code"]).status).toBe(0);
    });

    it("fail the architecture command", () => {
      const projectDir = createFixture(presetConfig, CIRCULAR_FIXTURE);
      const result = runFallow(fallow, projectDir, ["architecture"]);

      expect(result.status).toBe(FAILED_GATE_STATUS);
    });
  },
);
