import { describe, expect, it } from "vitest";
import {
  exportEntries,
  filesToExist,
  SOURCE_EXPORT_PACKAGES,
  specifierFor,
  typecheckSource,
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

  it("treats string targets as files to check, never to import", () => {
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
    expect(exportEntries("./index.js")).toEqual([]);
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

describe("SOURCE_EXPORT_PACKAGES", () => {
  it("names the Nuxt layers that export TypeScript source", () => {
    expect([...SOURCE_EXPORT_PACKAGES].sort()).toEqual([
      "@neon-pixels/nuxt-auth",
      "@neon-pixels/nuxt-base",
      "@neon-pixels/nuxt-ui",
    ]);
  });
});
