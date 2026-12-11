// CI gate: fail a pull request that changes a published package without a
// changeset naming it. Usage: node scripts/release/check-changeset.ts [base-ref]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  checkChangesets,
  MAJOR_APPROVAL_LABEL,
  parseLabels,
  type GateResult,
} from "./changeset-gate.ts";
import { listWorkspacePackages } from "./workspace.ts";

const DEFAULT_BASE_REF = "origin/main";
const CHANGESET_DIRECTORY = ".changeset";
const NON_CHANGESET_FILES = new Set([".changeset/README.md"]);

function git(args: string[]): string[] {
  return execFileSync("git", args, { encoding: "utf-8" })
    .split("\n")
    .filter((line) => line.length > 0);
}

function isChangesetFile(file: string): boolean {
  return file.endsWith(".md") && !NON_CHANGESET_FILES.has(file);
}

function readChangesets(range: string): string[] {
  return git([
    "diff",
    "--name-only",
    "--no-renames",
    "--diff-filter=AM",
    range,
    "--",
    CHANGESET_DIRECTORY,
  ])
    .filter(isChangesetFile)
    .map((file) => readFileSync(file, "utf-8"));
}

function problemMessages({
  missing,
  unknown,
  unapprovedMajors,
  missingDependents,
}: GateResult): string[] {
  return [
    ...missing.map(
      (name) =>
        `${name} changed but no changeset names it. Run "pnpm changeset" and commit the file.`,
    ),
    ...unknown.map(
      (name) => `A changeset names ${name}, which is not a workspace package.`,
    ),
    ...unapprovedMajors.map(
      (name) =>
        `A changeset bumps ${name} by major. A major needs the maintainer's "${MAJOR_APPROVAL_LABEL}" label on the pull request.`,
    ),
    ...missingDependents.map(
      ({ major, dependent }) =>
        `A changeset bumps ${major} by major, but ${dependent} depends on it and no changeset names ${dependent}. Add a changeset for ${dependent} and choose its bump.`,
    ),
  ];
}

function main(): number {
  const range = `${process.argv[2] ?? DEFAULT_BASE_REF}...HEAD`;
  const result = checkChangesets({
    changedFiles: git(["diff", "--name-only", "--no-renames", range]),
    changesetContents: readChangesets(range),
    packages: listWorkspacePackages(process.cwd()),
    labels: parseLabels(process.env.PR_LABELS),
  });

  const problems = problemMessages(result);
  for (const problem of problems) {
    console.error(`::error::${problem}`);
  }
  if (problems.length === 0) {
    console.log("Changeset check passed.");
  }
  return problems.length === 0 ? 0 : 1;
}

process.exitCode = main();
