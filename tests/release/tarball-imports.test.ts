import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { listWorkspacePackages } from "../../scripts/release/workspace.ts";
import {
  exportEntries,
  externalPeerDependencies,
  filesToExist,
  importSpecifiers,
  SOURCE_EXPORT_PACKAGES,
  specifierFor,
  splitDiagnostics,
  typecheckSource,
  typedSpecifiers,
} from "../../scripts/release/tarball-imports.ts";

describe("exportEntries", () => {
  it("reads compiled entries with types and a runtime file", () => {
    expect(
      exportEntries({
        ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
      }),
    ).toEqual([
      {
        subpath: ".",
        files: ["./dist/index.d.ts", "./dist/index.js"],
        importFile: "./dist/index.js",
        typesFile: "./dist/index.d.ts",
      },
    ]);
  });

  it("treats non-JavaScript string targets as files to check, never to import", () => {
    expect(
      exportEntries({ "./package.json": "./package.json", ".": "./base.json" }),
    ).toEqual([
      { subpath: "./package.json", files: ["./package.json"] },
      { subpath: ".", files: ["./base.json"] },
    ]);
  });

  it("does not import or typecheck TypeScript source targets", () => {
    const entry = exportEntries({ ".": { default: "./nuxt.config.ts" } })[0];
    expect(entry?.importFile).toBeUndefined();
    expect(entry?.typesFile).toBeUndefined();
  });

  it("skips wildcard subpaths and a non-object exports field", () => {
    expect(exportEntries({ "./*": "./dist/*.js" })).toEqual([]);
    expect(exportEntries(undefined)).toEqual([]);
    expect(exportEntries(42)).toEqual([]);
  });
});

describe("filesToExist", () => {
  it("lists every file an entry points at, so a missing .d.ts is caught", () => {
    const entries = exportEntries({
      ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
      "./package.json": "./package.json",
    });
    expect(filesToExist(entries)).toEqual([
      "./dist/index.d.ts",
      "./dist/index.js",
      "./package.json",
    ]);
  });
});

describe("specifierFor", () => {
  it("maps the root and subpath entries to import specifiers", () => {
    expect(specifierFor("@neon-pixels/db", ".")).toBe("@neon-pixels/db");
    expect(specifierFor("@neon-pixels/db", "./testing")).toBe(
      "@neon-pixels/db/testing",
    );
  });
});

describe("typecheckSource", () => {
  it("imports every specifier once", () => {
    const source = typecheckSource(["@scope/a", "@scope/a/testing"]);
    expect(source).toContain('import * as entry0 from "@scope/a";');
    expect(source).toContain('import * as entry1 from "@scope/a/testing";');
    expect(source).toContain("export const entries = [entry0, entry1];");
  });
});

describe("nested and multi-condition exports", () => {
  it("collects every file, including require and nested conditions", () => {
    const entries = exportEntries({
      ".": {
        import: { types: "./dist/index.d.mts", default: "./dist/index.mjs" },
        require: "./dist/index.cjs",
      },
    });
    expect(entries[0]?.files).toEqual([
      "./dist/index.d.mts",
      "./dist/index.mjs",
      "./dist/index.cjs",
    ]);
    expect(entries[0]?.importFile).toBe("./dist/index.mjs");
    expect(entries[0]?.typesFile).toBe("./dist/index.d.mts");
  });

  it("fails loudly on an entry that points at no file", () => {
    expect(() => exportEntries({ ".": { node: null } })).toThrow(
      'Export "." points at no file.',
    );
  });
});

const packed = (
  name: string,
  exportsField: unknown,
  peerDependencies: Record<string, string> = {},
) => ({ name, entries: exportEntries(exportsField), peerDependencies });

describe("importSpecifiers and typedSpecifiers", () => {
  const compiled = packed("@scope/a", {
    ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
    "./testing": { types: "./dist/testing.d.ts", default: "./dist/testing.js" },
    "./package.json": "./package.json",
  });
  const source = packed("@neon-pixels/nuxt-base", {
    ".": "./nuxt.config.ts",
  });

  it("lists compiled entries only, never JSON files", () => {
    expect(importSpecifiers([compiled])).toEqual([
      "@scope/a",
      "@scope/a/testing",
    ]);
    expect(typedSpecifiers([compiled])).toEqual([
      "@scope/a",
      "@scope/a/testing",
    ]);
  });

  it("leaves out the named source layers", () => {
    const sourceWithJs = packed("@neon-pixels/nuxt-ui", {
      ".": { types: "./x.d.ts", default: "./x.js" },
    });
    expect(importSpecifiers([source, sourceWithJs])).toEqual([]);
    expect(typedSpecifiers([source, sourceWithJs])).toEqual([]);
  });
});

describe("externalPeerDependencies", () => {
  it("installs the first range when packages declare different ones", () => {
    expect(
      externalPeerDependencies([
        packed("@scope/a", { ".": "./a.json" }, { vue: "^3.4" }),
        packed("@scope/b", { ".": "./b.json" }, { vue: ">=3.4 <4" }),
        packed("@scope/c", { ".": "./c.json" }, { vue: "^3.4" }),
      ]),
    ).toEqual({ vue: "^3.4" });
  });

  it("keeps outside peers and drops the sibling tarballs under test", () => {
    const peers = externalPeerDependencies([
      packed("@scope/a", { ".": "./a.json" }, { vue: "^3", "@scope/b": "^1" }),
      packed("@scope/b", { ".": "./b.json" }),
    ]);
    expect(peers).toEqual({ vue: "^3" });
  });
});

describe("exports resolution", () => {
  it("resolves import before require, as Node ESM does", () => {
    const entry = exportEntries({
      ".": {
        require: { types: "./index.d.cts", default: "./index.cjs" },
        import: { types: "./index.d.mts", default: "./index.mjs" },
      },
    })[0];
    expect(entry?.importFile).toBe("./index.mjs");
    expect(entry?.typesFile).toBe("./index.d.mts");
  });

  it("imports compiled JavaScript behind a plain string target", () => {
    expect(exportEntries({ "./utils": "./dist/utils.js" })[0]?.importFile).toBe(
      "./dist/utils.js",
    );
  });

  it("reads the string and condition-only shorthands as the root entry", () => {
    expect(exportEntries("./dist/index.js")[0]?.subpath).toBe(".");
    expect(
      exportEntries({ import: "./a.mjs", default: "./a.cjs" })[0]?.files,
    ).toEqual(["./a.mjs", "./a.cjs"]);
  });
});

describe("splitDiagnostics", () => {
  const thirdParty =
    "node_modules/drizzle-orm/a.d.ts(1,1): error TS2307: Cannot find module 'x'.\n  extra detail";
  const own =
    "node_modules/@neon-pixels/db/dist/a.d.ts(2,2): error TS2307: no.";

  it("drops third-party diagnostics with their detail lines", () => {
    expect(splitDiagnostics(thirdParty)).toEqual({
      own: [],
      thirdParty: [thirdParty],
    });
  });

  it("keeps the typecheck file and installed @neon-pixels packages", () => {
    const typecheck = "typecheck.ts(1,1): error TS2307: no.";
    expect(splitDiagnostics(`${thirdParty}\n${own}\n${typecheck}`).own).toEqual(
      [own, typecheck],
    );
  });

  it("drops a dependency nested under one of our packages", () => {
    const nested =
      "node_modules/@neon-pixels/db/node_modules/zod/a.d.ts(1,1): error TS1: x";
    expect(splitDiagnostics(nested).thirdParty).toEqual([nested]);
  });

  it("drops a dependency resolved through a parent node_modules", () => {
    const parent = "../../node_modules/zod/a.d.ts(1,1): error TS1: x";
    expect(splitDiagnostics(parent).thirdParty).toEqual([parent]);
  });

  it("keeps a global error that follows a third-party diagnostic", () => {
    const global = "error TS2688: Cannot find type definition file for 'node'.";
    expect(splitDiagnostics(`${thirdParty}\n${global}`).own).toEqual([global]);
  });

  it("keeps output that is not a located diagnostic", () => {
    expect(splitDiagnostics("tsc crashed").own).toEqual(["tsc crashed"]);
  });
});

describe("SOURCE_EXPORT_PACKAGES", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const exportsSourceTypeScript = (directory: string): boolean =>
    exportEntries(
      JSON.parse(readFileSync(join(root, directory, "package.json"), "utf-8"))
        .exports,
    ).some((entry) => entry.files.some((file) => /(?<!\.d)\.ts$/.test(file)));

  it("is exactly the workspace packages that export TypeScript source", () => {
    const sourcePackages = listWorkspacePackages(root)
      .filter((workspacePackage) =>
        exportsSourceTypeScript(workspacePackage.directory),
      )
      .map((workspacePackage) => workspacePackage.name);
    expect(sourcePackages.sort()).toEqual([...SOURCE_EXPORT_PACKAGES].sort());
  });
});
