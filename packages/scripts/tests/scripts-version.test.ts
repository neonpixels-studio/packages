import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkScriptsVersions,
  formatMismatch,
  formatNotCheckable,
} from "../src/scripts-version/check.ts";
import {
  listWorkflowFilesIn,
  readPackageVersion,
  runScriptsVersionCheck,
  type ScriptsVersionEnvironment,
} from "../src/scripts-version/run.ts";

function check(content: string, expected = "0.9.0") {
  return checkScriptsVersions([{ file: "ci.yml", content }], expected);
}

describe("checkScriptsVersions", () => {
  it("passes when every input matches", () => {
    const report = check(
      "jobs:\n  a:\n    with:\n      scripts-version: 0.9.0",
    );
    expect(report).toEqual({ checked: 1, mismatches: [], notCheckable: [] });
  });

  it("reports file, line, found, and expected for a mismatch", () => {
    const report = check("on: push\nwith:\n  scripts-version: 0.8.0");
    expect(report.mismatches).toEqual([
      { file: "ci.yml", line: 3, found: "0.8.0", expected: "0.9.0" },
    ]);
    expect(formatMismatch(report.mismatches[0]!)).toBe(
      "ci.yml:3 scripts-version is 0.8.0, expected 0.9.0",
    );
  });

  it("passes when there are no inputs", () => {
    expect(check("name: ci\non: push")).toEqual({
      checked: 0,
      mismatches: [],
      notCheckable: [],
    });
  });

  it("handles quotes and trailing comments", () => {
    expect(check(`  scripts-version: "0.9.0"`).mismatches).toEqual([]);
    expect(check(`  scripts-version: '0.9.0'`).mismatches).toEqual([]);
    expect(check(`  scripts-version: 0.9.0 # pinned`).mismatches).toEqual([]);
    expect(check(`  scripts-version: "0.8.0" # old`).mismatches).toHaveLength(
      1,
    );
  });

  it("ignores a bare declaration key and other keys", () => {
    const content =
      "inputs:\n  scripts-version:\n    type: string\nSCRIPTS_VERSION: 1.0.0";
    expect(check(content).checked).toBe(0);
  });

  it("reports an expression as not checkable", () => {
    const report = check("  scripts-version: ${{ vars.VERSION }}");
    expect(report.mismatches).toEqual([]);
    expect(report.notCheckable).toHaveLength(1);
    expect(formatNotCheckable(report.notCheckable[0]!)).toContain(
      "is ${{ vars.VERSION }}, which cannot be checked",
    );
  });

  it("handles list items, quoted keys, and flow mappings", () => {
    expect(check("- scripts-version: 0.8.0").mismatches).toHaveLength(1);
    expect(check(`"scripts-version": 0.8.0`).mismatches).toHaveLength(1);
    expect(check("with: { scripts-version: 0.8.0 }").mismatches).toEqual([
      { file: "ci.yml", line: 1, found: "0.8.0", expected: "0.9.0" },
    ]);
    expect(check("with: { scripts-version: 0.9.0, a: b }").mismatches).toEqual(
      [],
    );
  });

  it("reports a block scalar as not checkable", () => {
    expect(check("scripts-version: >-\n  0.9.0").notCheckable).toHaveLength(1);
  });

  it("ignores a key with only a comment", () => {
    expect(check("scripts-version: # todo").checked).toBe(0);
  });

  it("handles a multi-line flow mapping and CRLF line endings", () => {
    const report = check("with: {\r\n  scripts-version: 0.9.0,\r\n}\r\n");
    expect(report).toEqual({ checked: 1, mismatches: [], notCheckable: [] });
    expect(
      check("a: 1\r\nscripts-version: 0.8.0\r\n").mismatches[0]?.line,
    ).toBe(2);
  });

  it("ignores commented-out and quoted occurrences", () => {
    expect(check("# with: { scripts-version: 0.8.0 }").checked).toBe(0);
    expect(check("  # scripts-version: 0.8.0").checked).toBe(0);
    expect(check('run: echo "a, scripts-version: 0.8.0"').checked).toBe(0);
    expect(check("with: { a: b } # was, scripts-version: 0.8.0").checked).toBe(
      0,
    );
  });

  it("ignores a flow-style declaration", () => {
    expect(
      check("scripts-version: { type: string, required: true }").checked,
    ).toBe(0);
    expect(check("inputs: { scripts-version: { type: string } }").checked).toBe(
      0,
    );
  });

  it("strips the tail of a flow mapping continuation line", () => {
    expect(check("  scripts-version: 0.9.0 }").mismatches).toEqual([]);
    expect(check("  scripts-version: 0.9.0, a: b").mismatches).toEqual([]);
  });

  it("does not check a default under a declaration", () => {
    expect(check("scripts-version:\n  default: 0.8.0").checked).toBe(0);
  });

  it("reports an explicitly empty value as a mismatch", () => {
    expect(check(`scripts-version: ""`).mismatches).toHaveLength(1);
  });

  it("reports anchors, aliases, and tags as not checkable", () => {
    for (const value of ["&v 0.9.0", "*v", "!!str 0.9.0"]) {
      expect(check(`scripts-version: ${value}`).notCheckable).toHaveLength(1);
    }
  });

  it("checks several files", () => {
    const report = checkScriptsVersions(
      [
        { file: "a.yml", content: "scripts-version: 0.9.0" },
        { file: "b.yml", content: "x: 1\nscripts-version: 0.1.0" },
        { file: "c.yaml", content: "scripts-version: 0.2.0" },
      ],
      "0.9.0",
    );
    expect(report.checked).toBe(3);
    expect(report.mismatches.map((finding) => finding.file)).toEqual([
      "b.yml",
      "c.yaml",
    ]);
  });
});

describe("runScriptsVersionCheck", () => {
  function environment(
    files: Record<string, string>,
  ): ScriptsVersionEnvironment {
    return {
      installedVersion: () => "0.9.0",
      listWorkflowFiles: () => Object.keys(files),
      readTextFile: (path) => files[path] ?? "",
    };
  }

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 0 when everything matches", () => {
    expect(
      runScriptsVersionCheck(
        environment({ "a.yml": "scripts-version: 0.9.0" }),
      ),
    ).toBe(0);
    expect(console.log).toHaveBeenCalledWith(
      "np-check-scripts-version: 1 scripts-version inputs, all 0.9.0",
    );
  });

  it("returns 1 when there are no workflow files", () => {
    expect(runScriptsVersionCheck(environment({}))).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("run it from the repository root"),
    );
  });

  it("prints mismatches and expressions together", () => {
    const code = runScriptsVersionCheck(
      environment({
        "a.yml": "scripts-version: 0.8.0\nscripts-version: ${{ x }}",
      }),
    );
    expect(code).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      "np-check-scripts-version: a.yml:1 scripts-version is 0.8.0, expected 0.9.0",
    );
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("a.yml:2 scripts-version is ${{ x }}"),
    );
  });

  it("returns 0 with no inputs", () => {
    expect(runScriptsVersionCheck(environment({ "a.yml": "name: x" }))).toBe(0);
  });

  it("returns 1 and prints each mismatch across files", () => {
    const code = runScriptsVersionCheck(
      environment({
        "a.yml": "scripts-version: 0.8.0",
        "b.yml": "scripts-version: 0.7.0",
      }),
    );
    expect(code).toBe(1);
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it("returns 1 for an expression", () => {
    expect(
      runScriptsVersionCheck(
        environment({ "a.yml": "scripts-version: ${{ inputs.v }}" }),
      ),
    ).toBe(1);
  });

  it("returns 1 when the environment throws", () => {
    const broken = {
      ...environment({}),
      installedVersion: () => {
        throw new Error("boom");
      },
    };
    expect(runScriptsVersionCheck(broken)).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      "np-check-scripts-version: boom",
    );
  });
});

describe("readPackageVersion", () => {
  it("reads this package's version", () => {
    expect(
      readPackageVersion(new URL("../package.json", import.meta.url)),
    ).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("throws when there is no version", () => {
    const directory = mkdtempSync(join(tmpdir(), "np-scripts-version-"));
    try {
      writeFileSync(join(directory, "package.json"), "{}");
      expect(() =>
        readPackageVersion(pathToFileURL(join(directory, "package.json"))),
      ).toThrow("no version");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("listWorkflowFilesIn", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "np-scripts-version-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("lists top-level yml and yaml workflows only", () => {
    const directory = join(root, ".github/workflows");
    mkdirSync(join(directory, "nested"), { recursive: true });
    for (const name of ["b.yaml", "a.yml", "notes.md", "nested/x.yml"]) {
      writeFileSync(join(directory, name), "");
    }
    expect(listWorkflowFilesIn(root)).toEqual([
      ".github/workflows/a.yml",
      ".github/workflows/b.yaml",
    ]);
  });

  it("returns nothing without a workflows directory", () => {
    expect(listWorkflowFilesIn(root)).toEqual([]);
  });
});
