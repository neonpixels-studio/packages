import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Manifest = {
  name: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

const PACKAGES_DIRECTORY = fileURLToPath(
  new URL("../packages", import.meta.url),
);
const SIBLING_PREFIX = "@neon-pixels/";
const SIBLING_RANGE = "workspace:^";
const PUBLISHED_FIELDS = [
  "dependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

function readManifests(): Manifest[] {
  return readdirSync(PACKAGES_DIRECTORY, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(PACKAGES_DIRECTORY, entry.name, "package.json"))
    .filter((path) => existsSync(path))
    .map((path) => JSON.parse(readFileSync(path, "utf-8")));
}

// Siblings must be `workspace:^`: pnpm publishes `workspace:*` as an exact
// version, which forces a dependent release on every sibling release once versions are independent.
function siblingRangeProblems(manifest: Manifest): string[] {
  return PUBLISHED_FIELDS.flatMap((field) =>
    Object.entries(manifest[field] ?? {})
      .filter(([name]) => name.startsWith(SIBLING_PREFIX))
      .filter(([, range]) => range !== SIBLING_RANGE)
      .map(
        ([name, range]) =>
          `${manifest.name} ${field}: ${name} is "${range}", expected "${SIBLING_RANGE}"`,
      ),
  );
}

describe("sibling package ranges", () => {
  it.each(readManifests())(
    "$name depends on @neon-pixels siblings with workspace:^",
    (manifest) => {
      expect(siblingRangeProblems(manifest)).toEqual([]);
    },
  );

  it("fails a manifest that uses workspace:*", () => {
    const manifest = {
      name: "@neon-pixels/synthetic",
      dependencies: { "@neon-pixels/other": "workspace:*" },
    };
    expect(siblingRangeProblems(manifest)).toEqual([
      '@neon-pixels/synthetic dependencies: @neon-pixels/other is "workspace:*", expected "workspace:^"',
    ]);
  });
});
