import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkChangesets,
  parseChangesetPackages,
  parseLabels,
} from "../../scripts/release/changeset-gate.ts";
import {
  listWorkspacePackages,
  type WorkspacePackage,
} from "../../scripts/release/workspace.ts";

const PACKAGES: WorkspacePackage[] = [
  { name: "@neon-pixels/alpha", directory: "packages/alpha", isPrivate: false },
  { name: "@neon-pixels/beta", directory: "packages/beta", isPrivate: false },
  {
    name: "@neon-pixels/internal",
    directory: "packages/internal",
    isPrivate: true,
  },
  {
    name: "@neon-pixels/core",
    directory: "packages/core",
    isPrivate: false,
  },
  {
    name: "@neon-pixels/ui",
    directory: "packages/ui",
    isPrivate: false,
    dependencies: ["@neon-pixels/core"],
  },
  {
    name: "@neon-pixels/preset",
    directory: "packages/preset",
    isPrivate: false,
    dependencies: ["@neon-pixels/core"],
  },
  {
    name: "@neon-pixels/tooling",
    directory: "packages/tooling",
    isPrivate: false,
    // A devDependency on core is not listed, so it is not a dependent.
    dependencies: [],
  },
];

const changesetFor = (...releases: [string, string][]) =>
  `---\n${releases.map(([name, bump]) => `"${name}": ${bump}`).join("\n")}\n---\n\nSummary.\n`;

const ALPHA_CHANGESET = `---
"@neon-pixels/alpha": minor
---

Add a thing.
`;

describe("parseChangesetPackages", () => {
  it("reads quoted and unquoted package names with a bump type", () => {
    const contents = `---\n"@neon-pixels/a": patch\n'@neon-pixels/b': minor\nplain: major\n---\n\nText`;
    expect(parseChangesetPackages(contents)).toEqual([
      "@neon-pixels/a",
      "@neon-pixels/b",
      "plain",
    ]);
  });

  it("ignores lines that are not releases and files without frontmatter", () => {
    expect(
      parseChangesetPackages(`---\n"@neon-pixels/a": none\n---\n`),
    ).toEqual([]);
    expect(parseChangesetPackages('"@neon-pixels/a": patch')).toEqual([]);
  });
});

describe("checkChangesets", () => {
  const check = (changedFiles: string[], changesetContents: string[] = []) =>
    checkChangesets({ changedFiles, changesetContents, packages: PACKAGES });

  it("fails when a published package's source changed without a changeset", () => {
    expect(check(["packages/alpha/src/index.ts"]).missing).toEqual([
      "@neon-pixels/alpha",
    ]);
  });

  it("passes when a changeset names the changed package", () => {
    expect(check(["packages/alpha/src/index.ts"], [ALPHA_CHANGESET])).toEqual({
      missing: [],
      unknown: [],
      unapprovedMajors: [],
      missingDependents: [],
    });
  });

  it("requires a changeset for every changed package, not just one", () => {
    const result = check(
      ["packages/alpha/src/a.ts", "packages/beta/src/b.ts"],
      [ALPHA_CHANGESET],
    );
    expect(result.missing).toEqual(["@neon-pixels/beta"]);
  });

  it.each([
    "tests/workflows/ci-workflow.test.ts",
    ".github/workflows/ci.yml",
    "scripts/release/check-tarballs.ts",
    "README.md",
    "CONTRIBUTING.md",
    "packages/alpha/tests/index.test.ts",
    "packages/alpha/src/index.spec.ts",
    "packages/alpha/README.md",
    "packages/alpha/CHANGELOG.md",
    "packages/internal/src/index.ts",
  ])("does not require a changeset for %s", (file) => {
    expect(check([file]).missing).toEqual([]);
  });

  it("does not match a package directory by prefix", () => {
    const result = check(["packages/alpha-extra/src/index.ts"]);
    expect(result.missing).toEqual([]);
  });

  it("rejects a major bump without the semver-major label", () => {
    const major = ALPHA_CHANGESET.replace("minor", "major");
    expect(check([], [major]).unapprovedMajors).toEqual(["@neon-pixels/alpha"]);
  });

  it("accepts a major bump when the pull request has the label", () => {
    const major = ALPHA_CHANGESET.replace("minor", "major");
    const result = checkChangesets({
      changedFiles: [],
      changesetContents: [major],
      packages: PACKAGES,
      labels: ["bug", "semver-major"],
    });
    expect(result.unapprovedMajors).toEqual([]);
  });

  it("requires every dependent of a major-bumped package to be named", () => {
    const major = changesetFor(["@neon-pixels/core", "major"]);
    expect(check([], [major]).missingDependents).toEqual([
      { major: "@neon-pixels/core", dependent: "@neon-pixels/ui" },
      { major: "@neon-pixels/core", dependent: "@neon-pixels/preset" },
    ]);
  });

  it("passes once the dependents are named, with any bump type", () => {
    const contents = changesetFor(
      ["@neon-pixels/core", "major"],
      ["@neon-pixels/ui", "patch"],
      ["@neon-pixels/preset", "minor"],
    );
    expect(check([], [contents]).missingDependents).toEqual([]);
  });

  it("accepts dependents named in a different changeset file", () => {
    const result = check(
      [],
      [
        changesetFor(["@neon-pixels/core", "major"]),
        changesetFor(
          ["@neon-pixels/ui", "patch"],
          ["@neon-pixels/preset", "patch"],
        ),
      ],
    );
    expect(result.missingDependents).toEqual([]);
  });

  it("still requires dependents when the label is present", () => {
    const result = checkChangesets({
      changedFiles: [],
      changesetContents: [changesetFor(["@neon-pixels/core", "major"])],
      packages: PACKAGES,
      labels: ["semver-major"],
    });
    expect(result.missingDependents).toHaveLength(2);
  });

  it("does not require a private dependent", () => {
    const packages: WorkspacePackage[] = [
      ...PACKAGES,
      {
        name: "@neon-pixels/private-app",
        directory: "packages/private-app",
        isPrivate: true,
        dependencies: ["@neon-pixels/core"],
      },
    ];
    const result = checkChangesets({
      changedFiles: [],
      changesetContents: [changesetFor(["@neon-pixels/core", "major"])],
      packages,
    });
    expect(
      result.missingDependents.map(
        (missingDependent) => missingDependent.dependent,
      ),
    ).not.toContain("@neon-pixels/private-app");
  });

  it("reports a major named in two changesets once", () => {
    const major = changesetFor(["@neon-pixels/alpha", "major"]);
    expect(check([], [major, major]).unapprovedMajors).toEqual([
      "@neon-pixels/alpha",
    ]);
  });

  it("does not require dependents for a minor bump", () => {
    const minor = changesetFor(["@neon-pixels/core", "minor"]);
    expect(check([], [minor]).missingDependents).toEqual([]);
  });

  it("ignores files in a package that its files list does not publish", () => {
    const packages: WorkspacePackage[] = [{ ...PACKAGES[0]!, files: ["dist"] }];
    const run = (file: string) =>
      checkChangesets({
        changedFiles: [file],
        changesetContents: [],
        packages,
      }).missing;
    expect(run("packages/alpha/tsconfig.json")).toEqual([]);
    expect(run("packages/alpha/vitest.config.ts")).toEqual([]);
    expect(run("packages/alpha/package.json")).toEqual(["@neon-pixels/alpha"]);
    expect(run("packages/alpha/dist/index.js")).toEqual(["@neon-pixels/alpha"]);
  });

  it("reports changeset package names that are not in the workspace", () => {
    const stale = ALPHA_CHANGESET.replace("alpha", "gone");
    expect(check([], [stale]).unknown).toEqual(["@neon-pixels/gone"]);
  });
});

describe("parseLabels", () => {
  it("reads a JSON array of label names", () => {
    expect(parseLabels('["bug","semver-major"]')).toEqual([
      "bug",
      "semver-major",
    ]);
  });

  it("treats an empty list, an empty string, and a missing variable as no labels", () => {
    expect(parseLabels("[]")).toEqual([]);
    expect(parseLabels("")).toEqual([]);
    expect(parseLabels(undefined)).toEqual([]);
  });

  it("rejects a value that is not an array of strings", () => {
    expect(() => parseLabels('{"a":1}')).toThrow("PR_LABELS");
    expect(() => parseLabels("[1]")).toThrow("PR_LABELS");
    expect(() => parseLabels("[bug")).toThrow("PR_LABELS");
  });
});

describe("listWorkspacePackages dependencies", () => {
  it("lists dependencies, peerDependencies, and optionalDependencies only", () => {
    const root = mkdtempSync(join(tmpdir(), "workspace-deps-"));
    try {
      mkdirSync(join(root, "packages", "sample"), { recursive: true });
      writeFileSync(
        join(root, "packages", "sample", "package.json"),
        JSON.stringify({
          name: "sample",
          dependencies: { a: "1" },
          peerDependencies: { b: "1" },
          optionalDependencies: { c: "1" },
          devDependencies: { d: "1" },
        }),
      );
      expect(listWorkspacePackages(root)[0]?.dependencies).toEqual([
        "a",
        "b",
        "c",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
