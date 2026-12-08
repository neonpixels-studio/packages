import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HUSKY_TEMPLATES = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "templates",
  "base",
  ".husky",
);
const POST_CHECKOUT_HOOK = join(HUSKY_TEMPLATES, "post-checkout");
const POST_MERGE_HOOK = join(HUSKY_TEMPLATES, "post-merge");
const FAIL_NPM_VARIABLE = "STUB_NPM_FAIL";
const INSTALL_WARNING = "run npm install by hand";
const IN_PROGRESS_STATE_PATHS = [
  ["a merge-backend rebase", "rebase-merge", "directory"],
  ["an apply-backend rebase", "rebase-apply", "directory"],
  ["a bisect", "BISECT_LOG", "file"],
] as const;
const BRANCH_CHECKOUT_FLAG = "1";
const FILE_CHECKOUT_FLAG = "0";
const NPM_STUB_OUTPUT = "STUB npm";
const EXECUTABLE_MODE = 0o755;

let sandbox: string;
let repository: string;
let stubBin: string;

function git(args: string[]): string {
  const result = spawnSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd: repository, encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

function commitFile(path: string, text: string): string {
  writeFileSync(join(repository, path), text);
  git(["add", path]);
  git(["commit", "--quiet", "-m", `Change ${path}`]);
  return git(["rev-parse", "HEAD"]);
}

function hookEnvironment(failInstall: boolean): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    PATH: `${stubBin}:${process.env.PATH ?? ""}`,
  };
  if (failInstall) {
    environment[FAIL_NPM_VARIABLE] = "1";
  }
  return environment;
}

function runPostCheckout(
  previous: string,
  next: string,
  flag: string,
  failInstall = false,
) {
  return spawnSync("sh", [POST_CHECKOUT_HOOK, previous, next, flag], {
    cwd: repository,
    encoding: "utf8",
    env: hookEnvironment(failInstall),
  });
}

function runPostMerge(previous: string, failInstall = false) {
  git(["update-ref", "ORIG_HEAD", previous]);
  return spawnSync("sh", [POST_MERGE_HOOK], {
    cwd: repository,
    encoding: "utf8",
    env: hookEnvironment(failInstall),
  });
}

function startInProgressOperation(statePath: string, kind: string) {
  const path = join(repository, git(["rev-parse", "--git-path", statePath]));
  if (kind === "directory") {
    mkdirSync(path);
    return;
  }
  writeFileSync(path, "");
}

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), "np-install-hooks-"));
  repository = join(sandbox, "repository");
  stubBin = join(sandbox, "bin");
  mkdirSync(repository);
  mkdirSync(stubBin);
  writeFileSync(
    join(stubBin, "npm"),
    `#!/bin/sh\necho "${NPM_STUB_OUTPUT} $*"\n[ -z "\${${FAIL_NPM_VARIABLE}:-}" ] || exit 1\n`,
  );
  chmodSync(join(stubBin, "npm"), EXECUTABLE_MODE);
  git(["init", "--quiet"]);
});

afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true });
});

describe("post-checkout", () => {
  it.each(["package.json", "package-lock.json"])(
    "runs npm install when a branch switch changes %s",
    (path) => {
      const previous = commitFile(path, "{}\n");
      const next = commitFile(path, '{ "changed": true }\n');
      const result = runPostCheckout(previous, next, BRANCH_CHECKOUT_FLAG);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(`${NPM_STUB_OUTPUT} install`);
    },
  );

  it("skips the install when a branch switch leaves dependencies alone", () => {
    const previous = commitFile("package.json", "{}\n");
    const next = commitFile("README.md", "# App\n");
    const result = runPostCheckout(previous, next, BRANCH_CHECKOUT_FLAG);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(NPM_STUB_OUTPUT);
  });

  it("skips the install on a file checkout even when dependencies differ", () => {
    const previous = commitFile("package.json", "{}\n");
    const next = commitFile("package.json", '{ "changed": true }\n');
    const result = runPostCheckout(previous, next, FILE_CHECKOUT_FLAG);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(NPM_STUB_OUTPUT);
  });

  it.each(IN_PROGRESS_STATE_PATHS)(
    "skips the install while %s is in progress",
    (_label, statePath, kind) => {
      const previous = commitFile("package.json", "{}\n");
      const next = commitFile("package.json", '{ "changed": true }\n');
      startInProgressOperation(statePath, kind);
      const result = runPostCheckout(previous, next, BRANCH_CHECKOUT_FLAG);
      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain(NPM_STUB_OUTPUT);
    },
  );

  it("finds the rebase state of a linked worktree", () => {
    const previous = commitFile("package.json", "{}\n");
    const next = commitFile("package.json", '{ "changed": true }\n');
    const worktree = join(sandbox, "worktree");
    git(["worktree", "add", "--quiet", "--detach", worktree]);
    const worktreeStatePath = spawnSync(
      "git",
      ["rev-parse", "--git-path", "rebase-merge"],
      { cwd: worktree, encoding: "utf8" },
    ).stdout.trim();
    mkdirSync(resolve(worktree, worktreeStatePath));
    const result = spawnSync(
      "sh",
      [POST_CHECKOUT_HOOK, previous, next, BRANCH_CHECKOUT_FLAG],
      { cwd: worktree, encoding: "utf8", env: hookEnvironment(false) },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(NPM_STUB_OUTPUT);
  });

  it("warns and exits 0 when the install fails", () => {
    const previous = commitFile("package.json", "{}\n");
    const next = commitFile("package.json", '{ "changed": true }\n');
    const result = runPostCheckout(previous, next, BRANCH_CHECKOUT_FLAG, true);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`${NPM_STUB_OUTPUT} install`);
    expect(result.stderr).toContain(INSTALL_WARNING);
  });
});

describe("post-merge", () => {
  it("runs npm install when a pull changes package.json", () => {
    const previous = commitFile("package.json", "{}\n");
    commitFile("package.json", '{ "changed": true }\n');
    const result = runPostMerge(previous);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`${NPM_STUB_OUTPUT} install`);
  });

  it("skips the install when a pull leaves dependencies alone", () => {
    const previous = commitFile("package.json", "{}\n");
    commitFile("README.md", "# App\n");
    const result = runPostMerge(previous);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain(NPM_STUB_OUTPUT);
  });

  it("warns and exits 0 when the install fails", () => {
    const previous = commitFile("package.json", "{}\n");
    commitFile("package.json", '{ "changed": true }\n');
    const result = runPostMerge(previous, true);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain(INSTALL_WARNING);
  });
});
