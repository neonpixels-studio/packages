import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LAYER_DIRECTORY } from "./helpers.ts";

const SETUP_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 120_000;
const FIXTURE_DIRECTORY = resolve(
  LAYER_DIRECTORY,
  "tests/fixtures/app-appearance-typecheck",
);
const REPOSITORY_BIN = resolve(LAYER_DIRECTORY, "../../node_modules/.bin");
const LAYER_BIN = resolve(LAYER_DIRECTORY, "node_modules/.bin");
const GENERATED = [".nuxt", "node_modules"];
const LAYER_SOURCE_PACKAGES = ["@neon-pixels/consent", "@neon-pixels/security"];

// `nuxt prepare` reads the built output of the packages the layer imports, and
// `pnpm test:ci` runs before `pnpm build`.
function buildSiblingPackages(): void {
  for (const name of LAYER_SOURCE_PACKAGES) {
    execFileSync("pnpm", ["--filter", name, "run", "build"], {
      cwd: LAYER_DIRECTORY,
      stdio: "pipe",
    });
  }
}

function removeGenerated(): void {
  for (const name of GENERATED) {
    rmSync(resolve(FIXTURE_DIRECTORY, name), { recursive: true, force: true });
  }
}

function typecheckOutput(): string {
  try {
    execFileSync(
      resolve(REPOSITORY_BIN, "tsc"),
      ["--noEmit", "-p", ".nuxt/tsconfig.app.json"],
      { cwd: FIXTURE_DIRECTORY, stdio: "pipe", encoding: "utf8" },
    );
    return "";
  } catch (error) {
    const { stdout, stderr, message } = error as {
      stdout?: string;
      stderr?: string;
      message: string;
    };
    return [stdout, stderr].filter(Boolean).join("\n") || message;
  }
}

beforeAll(() => {
  buildSiblingPackages();
  removeGenerated();
  execFileSync(resolve(LAYER_BIN, "nuxt"), ["prepare"], {
    cwd: FIXTURE_DIRECTORY,
    stdio: "pipe",
    env: { ...process.env, NUXT_TELEMETRY_DISABLED: "1" },
  });
}, SETUP_TIMEOUT_MS);

afterAll(removeGenerated);

it(
  "typechecks the layer's own files in an app that sets `appearance: false`",
  () => {
    expect(typecheckOutput()).toBe("");
  },
  TEST_TIMEOUT_MS,
);
