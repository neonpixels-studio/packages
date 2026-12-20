import { describe, expect, it } from "vitest";
import {
  decideBuild,
  watchedDirectories,
} from "../../scripts/playground/build-decision.ts";
import type { WorkspacePackage } from "../../scripts/release/workspace.ts";

const PACKAGES: WorkspacePackage[] = [
  {
    name: "@neon-pixels/ui",
    directory: "packages/ui",
    isPrivate: false,
    dependencies: ["@neon-pixels/base", "@neon-pixels/consent", "nuxt"],
  },
  {
    name: "@neon-pixels/base",
    directory: "packages/base",
    isPrivate: false,
    dependencies: ["@neon-pixels/security", "@neon-pixels/ui"],
  },
  {
    name: "@neon-pixels/consent",
    directory: "packages/consent",
    isPrivate: false,
  },
  {
    name: "@neon-pixels/security",
    directory: "packages/security",
    isPrivate: false,
  },
  {
    name: "@neon-pixels/stripe",
    directory: "packages/stripe",
    isPrivate: false,
  },
];

const WATCHED = ["packages/base", "packages/ui"];
const REFS = { cachedCommit: "aaa", commit: "bbb" };

function changed(files: string[]) {
  return () => files;
}

describe("watchedDirectories", () => {
  it("follows workspace dependencies transitively and ignores external ones", () => {
    expect(watchedDirectories(PACKAGES, "@neon-pixels/ui")).toEqual([
      "packages/base",
      "packages/consent",
      "packages/security",
      "packages/ui",
    ]);
  });

  it("throws when the package is not in the workspace", () => {
    expect(() => watchedDirectories(PACKAGES, "@neon-pixels/missing")).toThrow(
      "not a workspace package",
    );
  });
});

describe("decideBuild", () => {
  it("skips when only unwatched packages changed", () => {
    const decision = decideBuild(
      REFS,
      WATCHED,
      changed(["packages/stripe/src/index.ts", "pnpm-lock.yaml"]),
    );
    expect(decision.build).toBe(false);
  });

  it("builds when a watched package changed", () => {
    const decision = decideBuild(
      REFS,
      WATCHED,
      changed(["packages/stripe/README.md", "packages/base/app/app.vue"]),
    );
    expect(decision).toEqual({
      build: true,
      reason: "packages/base/app/app.vue changed",
    });
  });

  it("does not treat a sibling with a shared prefix as watched", () => {
    const decision = decideBuild(
      REFS,
      WATCHED,
      changed(["packages/ui-extra/index.ts"]),
    );
    expect(decision.build).toBe(false);
  });

  it("builds a deploy preview even when nothing watched changed", () => {
    const decision = decideBuild(
      { ...REFS, pullRequest: true },
      WATCHED,
      changed(["packages/stripe/src/index.ts"]),
    );
    expect(decision).toEqual({
      build: true,
      reason: "deploy previews always build",
    });
  });

  it("builds when there is no previous build", () => {
    const decision = decideBuild({ commit: "bbb" }, WATCHED, changed([]));
    expect(decision.build).toBe(true);
  });

  it("builds when rebuilding the same commit", () => {
    const decision = decideBuild(
      { cachedCommit: "bbb", commit: "bbb" },
      WATCHED,
      changed([]),
    );
    expect(decision.build).toBe(true);
  });

  it("builds when git cannot diff the commits", () => {
    const decision = decideBuild(REFS, WATCHED, () => {
      throw new Error("bad object aaa");
    });
    expect(decision).toEqual({
      build: true,
      reason: "could not diff the commits: bad object aaa",
    });
  });
});
