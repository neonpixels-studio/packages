import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TEMPLATE_DIRECTORIES = ["base", "nuxt"] as const;
const CALL_LOG = "calls.log";
const STUB_NPM = `#!/bin/sh
echo "npm $*" >> "$CALL_LOG"
echo "BASE_BRANCH=$BASE_BRANCH" >> "$CALL_LOG"
[ "$FAIL_STEP" = "$2" ] && exit 1
exit 0
`;
const STUB_NPX = `#!/bin/sh
echo "npx NODE_ENV=$NODE_ENV $*" >> "$CALL_LOG"
[ "$FAIL_STEP" = "$2" ] && exit 1
exit 0
`;

let workspace: string;

const ISOLATED_GIT_ENVIRONMENT = {
  PATH: process.env.PATH,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

function git(...args: string[]): void {
  const result = spawnSync("git", args, {
    cwd: workspace,
    encoding: "utf8",
    env: ISOLATED_GIT_ENVIRONMENT,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr);
  }
}

function createRepository(scripts: Record<string, string>, branch?: string) {
  git("init", "--quiet");
  git(
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.test",
    "commit",
    "--quiet",
    "--allow-empty",
    "-m",
    "init",
  );
  writeFileSync(join(workspace, "package.json"), JSON.stringify({ scripts }));
  if (branch) {
    git("update-ref", `refs/remotes/origin/${branch}`, "HEAD");
  }
}

function installStub(name: string, body: string): void {
  const path = join(workspace, "bin", name);
  mkdirSync(join(workspace, "bin"), { recursive: true });
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

function runHook(directory: string, extraEnv: Record<string, string> = {}) {
  const template = fileURLToPath(
    new URL(`../templates/${directory}/.husky/pre-push`, import.meta.url),
  );
  const nodeDirectory = join(process.execPath, "..");
  const result = spawnSync("/bin/sh", [template], {
    cwd: workspace,
    encoding: "utf8",
    env: {
      PATH: `${join(workspace, "bin")}:${nodeDirectory}:/usr/bin:/bin`,
      CALL_LOG: join(workspace, CALL_LOG),
      ...extraEnv,
    },
  });
  const log = readCallLog();
  return { status: result.status, stderr: result.stderr, log };
}

function readCallLog(): string[] {
  try {
    return readFileSync(join(workspace, CALL_LOG), "utf8").split("\n");
  } catch {
    return [];
  }
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "pre-push-"));
  installStub("npm", STUB_NPM);
  installStub("npx", STUB_NPX);
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe.each(TEMPLATE_DIRECTORIES)(
  "synced pre-push template (%s)",
  (directory) => {
    const scripts = {
      "lint:ci": "x",
      lint: "x",
      typecheck: "x",
      "test:ci": "x",
    };

    it("runs lint:ci when the repository has it and the base branch exists", () => {
      createRepository(scripts, "main");
      const { status, log } = runHook(directory);
      expect(status).toBe(0);
      expect(log).toContain("npm run lint:ci");
      expect(log).not.toContain("npm run lint");
      expect(log).toContain("npm run typecheck");
      expect(log).toContain("npm run test:ci");
      expect(log).toContain("BASE_BRANCH=main");
    });

    it("runs lint when the repository has no lint:ci script", () => {
      createRepository({ lint: "x", typecheck: "x", "test:ci": "x" }, "main");
      const { status, log, stderr } = runHook(directory);
      expect(status).toBe(0);
      expect(log).toContain("npm run lint");
      expect(log).not.toContain("npm run lint:ci");
      expect(stderr).toBe("");
    });

    it("honors BASE_BRANCH and falls back to lint when that ref is missing", () => {
      createRepository(scripts, "develop");
      const custom = runHook(directory, { BASE_BRANCH: "develop" });
      expect(custom.status).toBe(0);
      expect(custom.log).toContain("npm run lint:ci");
      expect(custom.log).toContain("BASE_BRANCH=develop");

      rmSync(join(workspace, CALL_LOG));
      const missing = runHook(directory);
      expect(missing.log).toContain("npm run lint");
      expect(missing.log).not.toContain("npm run lint:ci");
      expect(missing.status).toBe(0);
      expect(missing.log).toContain("npm run typecheck");
      expect(missing.log).toContain("npm run test:ci");
      expect(missing.stderr).toContain("origin/main not found");
    });

    it.each([
      ["lint:ci", ["npm run typecheck", "npm run test:ci"]],
      ["typecheck", ["npm run test:ci"]],
      ["test:ci", []],
    ])("fails the push and stops when %s fails", (failing, later) => {
      createRepository(scripts, "main");
      const { status, log } = runHook(directory, { FAIL_STEP: failing });
      expect(status).not.toBe(0);
      expect(log).toContain(`npm run ${failing}`);
      for (const step of later) {
        expect(log).not.toContain(step);
      }
    });
  },
);

describe("nuxt pre-push template", () => {
  it("runs nuxt prepare in development mode", () => {
    createRepository(
      { "lint:ci": "x", typecheck: "x", "test:ci": "x" },
      "main",
    );
    const { log } = runHook("nuxt");
    expect(log).toContain("npx NODE_ENV=development nuxt prepare");
  });

  it("fails the push when nuxt prepare fails", () => {
    createRepository(
      { "lint:ci": "x", typecheck: "x", "test:ci": "x" },
      "main",
    );
    const { status, log } = runHook("nuxt", { FAIL_STEP: "prepare" });
    expect(status).not.toBe(0);
    expect(log).toContain("npx NODE_ENV=development nuxt prepare");
    expect(log).not.toContain("npm run typecheck");
  });
});
