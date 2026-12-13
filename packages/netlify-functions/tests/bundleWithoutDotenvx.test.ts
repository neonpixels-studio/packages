import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Builds the real dist entry the way a consumer gets it, installs it in a
// directory where @dotenvx/dotenvx cannot be resolved, bundles an app with
// esbuild (Netlify's function bundler), and runs the bundle.

const BUILD_TIMEOUT_MS = 120_000;
const RUN_TIMEOUT_MS = 30_000;
const CHILD_TIMEOUT_MS = 20_000;
const PACKAGE_NAME = "@neon-pixels/netlify-functions";
const PACKAGE_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), "..");

function resolveBinary(name: string): string {
  return join(PACKAGE_DIRECTORY, "../../node_modules/.bin", name);
}

function linkSentry(appDirectory: string): void {
  const sentryDirectory = join(appDirectory, "node_modules/@sentry");
  mkdirSync(sentryDirectory, { recursive: true });
  const realSentry = realpathSync(
    join(PACKAGE_DIRECTORY, "node_modules/@sentry/node"),
  );
  symlinkSync(realSentry, join(sentryDirectory, "node"), "dir");
}

function installBuiltPackage(
  appDirectory: string,
  distDirectory: string,
): void {
  const installed = join(appDirectory, "node_modules", PACKAGE_NAME);
  mkdirSync(installed, { recursive: true });
  cpSync(distDirectory, join(installed, "dist"), { recursive: true });
  writeFileSync(
    join(installed, "package.json"),
    JSON.stringify({
      name: PACKAGE_NAME,
      type: "module",
      exports: { ".": "./dist/index.js" },
    }),
  );
}

function appSource(envOption: string): string {
  return `
import { scheduledFunction } from "${PACKAGE_NAME}";
const handler = scheduledFunction(
  { name: "probe", environment: () => "test", env: ${envOption} },
  async ({ deployContext }) => Response.json({ deployContext, token: process.env.PROBE_TOKEN ?? null }),
);
try {
  const response = await handler(new Request("https://example.invalid/"), { deploy: { context: "production" } });
  console.log(JSON.stringify(await response.json()));
} catch (error) {
  console.log(JSON.stringify({ error: error.message }));
}
`;
}

describe("built entry without @dotenvx/dotenvx", () => {
  let workspace: string;
  let appDirectory: string;

  async function bundleAndRun(
    envOption: string,
    directory = appDirectory,
    external: string[] = [],
  ) {
    const entry = join(directory, "function.mjs");
    writeFileSync(entry, appSource(envOption));
    const outfile = join(directory, `bundle-${Math.random()}.mjs`);
    const result = await build({
      entryPoints: [entry],
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      external: ["@sentry/node", ...external],
      logLevel: "silent",
    });
    const output = execFileSync("node", [outfile], {
      cwd: directory,
      encoding: "utf8",
      timeout: CHILD_TIMEOUT_MS,
    });
    return { result, output: JSON.parse(output) as Record<string, unknown> };
  }

  beforeAll(() => {
    workspace = mkdtempSync(join(tmpdir(), "netlify-functions-bundle-"));
    appDirectory = join(workspace, "app");
    const distDirectory = join(workspace, "dist");
    execFileSync(
      resolveBinary("tsdown"),
      ["--out-dir", distDirectory, "--no-dts"],
      { cwd: PACKAGE_DIRECTORY, stdio: "pipe" },
    );
    installBuiltPackage(appDirectory, distDirectory);
    linkSentry(appDirectory);
  }, BUILD_TIMEOUT_MS);

  afterAll(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  it(
    "cannot resolve dotenvx from the app directory",
    () => {
      expect(() =>
        execFileSync(
          "node",
          ["--input-type=module", "-e", 'await import("@dotenvx/dotenvx")'],
          { cwd: appDirectory, stdio: "pipe", timeout: CHILD_TIMEOUT_MS },
        ),
      ).toThrow(/Cannot find package '@dotenvx\/dotenvx'/);
    },
    RUN_TIMEOUT_MS,
  );

  it(
    "fails to bundle a static dotenvx import, so the checks below are real",
    async () => {
      const entry = join(appDirectory, "static.mjs");
      writeFileSync(entry, 'import dotenvx from "@dotenvx/dotenvx"; dotenvx;');
      await expect(
        build({
          entryPoints: [entry],
          write: false,
          bundle: true,
          platform: "node",
          format: "esm",
          logLevel: "silent",
        }),
      ).rejects.toThrow(/Could not resolve/);
    },
    RUN_TIMEOUT_MS,
  );

  it(
    "bundles and runs with env: false",
    async () => {
      const { result, output } = await bundleAndRun("false");
      expect(result.errors).toEqual([]);
      expect(output).toEqual({ deployContext: "production", token: null });
    },
    RUN_TIMEOUT_MS,
  );

  it(
    "bundles and runs with a custom loader",
    async () => {
      const { result, output } = await bundleAndRun(
        '{ load: () => { process.env.PROBE_TOKEN = "from-loader"; } }',
      );
      expect(result.errors).toEqual([]);
      expect(output).toEqual({
        deployContext: "production",
        token: "from-loader",
      });
    },
    RUN_TIMEOUT_MS,
  );

  it(
    "names the package to install when default loading runs without it",
    async () => {
      const { result, output } = await bundleAndRun("undefined");
      expect(result.errors).toEqual([]);
      expect(output.error).toContain("@dotenvx/dotenvx is not installed");
      expect(output.error).toContain("pnpm add @dotenvx/dotenvx");
    },
    RUN_TIMEOUT_MS,
  );

  it(
    "reports a broken dotenvx install as is, not as not installed",
    async () => {
      const brokenDirectory = join(workspace, "broken");
      installBuiltPackage(brokenDirectory, join(workspace, "dist"));
      linkSentry(brokenDirectory);
      const stub = join(brokenDirectory, "node_modules/@dotenvx/dotenvx");
      mkdirSync(stub, { recursive: true });
      writeFileSync(
        join(stub, "package.json"),
        JSON.stringify({ name: "@dotenvx/dotenvx", main: "index.js" }),
      );
      writeFileSync(
        join(stub, "index.js"),
        'require("dotenvx-missing-dependency");',
      );
      const { output } = await bundleAndRun("undefined", brokenDirectory, [
        "@dotenvx/dotenvx",
      ]);
      expect(output.error).toContain("dotenvx-missing-dependency");
      expect(output.error).not.toContain("is not installed");
    },
    RUN_TIMEOUT_MS,
  );

  it(
    "loads a working dotenvx through the dynamic import",
    async () => {
      const workingDirectory = join(workspace, "working");
      installBuiltPackage(workingDirectory, join(workspace, "dist"));
      linkSentry(workingDirectory);
      const stub = join(workingDirectory, "node_modules/@dotenvx/dotenvx");
      mkdirSync(stub, { recursive: true });
      writeFileSync(
        join(stub, "package.json"),
        JSON.stringify({ name: "@dotenvx/dotenvx", main: "index.js" }),
      );
      writeFileSync(
        join(stub, "index.js"),
        "module.exports = { config: ({ path, strict }) => { process.env.PROBE_TOKEN = `${path}:${strict}`; } };",
      );
      for (const external of [["@dotenvx/dotenvx"], []]) {
        const { output } = await bundleAndRun(
          "undefined",
          workingDirectory,
          external,
        );
        expect(output.token).toBe(".env.production:true");
      }
    },
    RUN_TIMEOUT_MS,
  );
});
